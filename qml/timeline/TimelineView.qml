pragma ComponentBehavior: Bound

import QtQuick
import QtQuick.Controls
import QtQuick.Layouts
import "../components"

EditorPanel {
    id: view
    objectName: "timeline"

    required property var store
    required property var preview
    required property var project
    required property var assets
    required property bool compact
    required property var canvas
    property var timelineMedia: null
    property string symbolFont
    required property var linkSequence
    required property var deleteSequence
    required property var backspaceSequence
    required property string linkShortcutText
    required property string deleteShortcutText
    property var splitSequence: "Ctrl+K"
    property string splitShortcutText: "Ctrl+K"
    property var duplicateSequence: "Ctrl+D"
    property string duplicateShortcutText: "Ctrl+D"
    property bool snapEnabled: true
    property real zoomLevel: 1
    property bool navigationShortcutsEnabled: true
    property bool clipboardShortcutsEnabled: true
    property var clipClipboard: null
    property real nextSubtitleStartUs: -1
    property real rangeInUs: -1
    property real rangeOutUs: -1
    readonly property string projectId: project.id || ""
    readonly property var exportRange: rangeInUs >= 0 && rangeOutUs > rangeInUs && rangeOutUs <= preview.durationUs
        ? { inUs: rangeInUs, outUs: rangeOutUs } : null

    onProjectIdChanged: {
        clearRange()
        clipClipboard = null
    }

    readonly property var clips: Array.from(project.clips || [])
    readonly property var links: Array.from(project.avLinks || [])
    readonly property var markers: Array.from(project.markers || [])
    readonly property real lastMarkerUs: markers.reduce((last, marker) => Math.max(last, marker.timeUs), 0)
    readonly property var assetsById: {
        const byId = Object.create(null)
        for (const asset of assets)
            byId[asset.id] = asset
        return byId
    }
    readonly property var clipsById: {
        const byId = Object.create(null)
        for (const clip of clips)
            byId[clip.id] = clip
        return byId
    }
    readonly property var clipsByTrack: {
        const byTrack = Object.create(null)
        for (const clip of clips) {
            if (!byTrack[clip.trackId])
                byTrack[clip.trackId] = []
            byTrack[clip.trackId].push(clip)
        }
        return byTrack
    }
    readonly property var lanes: makeLanes(project.tracks, null)
    readonly property var visualLanes: movingClips.placement
        ? makeLanes(movingClips.placement.tracks, movingClips.placement.trackNames) : lanes
    readonly property bool hasClipSelection: selection.clipIds.length > 0
    readonly property bool selectionEditable: hasClipSelection && (typeof store.canEditClips !== "function"
        || store.canEditClips(selection.clipIds))
    readonly property string clipLinkAction: selection.linkAction
    readonly property var selectedSubtitle: {
        const clip = selection.clipIds.length === 1 ? clipsById[selection.clipIds[0]] : null
        return clip?.content?.kind ? clip : null
    }
    readonly property bool contextMenuOpen: contextMenus.opened || tracksMenu.visible || navigation.popupOpen
        || Boolean(activeTrackHeader?.editing)
    property TimelineTrackHeader activeTrackHeader
    property int editEdge: 0
    property real editOffsetUs: 0
    property var trimClipIds: []

    /**
     * Uses the same track layout for the persisted timeline and a drop projection.
     * @param {Array<Object>} tracks Timeline tracks in manifest order.
     * @param {?Object} names Projected names by track ID, if available.
     * @returns {Array<Object>} Lanes in their on-screen order.
     */
    function makeLanes(tracks, names) {
        const named = Array.from(tracks || [], track => ({
            id: track.id, kind: track.kind, label: names?.[track.id] || store.trackName(track.id),
            outputEnabled: track.outputEnabled !== false, locked: Boolean(track.locked)
        }))
        const subtitles = named.filter(track => track.kind === "subtitle").reverse()
        const video = named.filter(track => track.kind === "video").reverse()
        const audio = named.filter(track => track.kind === "audio")
        return (subtitles.length ? subtitles : [{ id: "", kind: "subtitle" }])
            .concat(video.length ? video : [{ id: "", kind: "video" }])
            .concat(audio.length ? audio : [{ id: "", kind: "audio" }])
    }

    /**
     * Formats project time in minutes and seconds, or as the full playhead timecode.
     * @param {number} timeUs Project time in microseconds.
     * @param {boolean} frames Whether to include the frame field.
     * @returns {string} A time label using padded fields.
     */
    function timeLabel(timeUs, frames) {
        const fps = canvas.fpsNum / canvas.fpsDen || 30
        const nominalFps = Math.max(1, Math.round(fps))
        // Frame stepping rounds the ideal timestamp to the nearest microsecond.
        const frame = frames ? Math.floor((timeUs + 0.5) * fps / 1000000) : 0
        const seconds = Math.floor(frames ? frame / nominalFps : timeUs / 1000000)
        const ss = String(seconds % 60).padStart(2, "0")
        const minutes = Math.floor(seconds / 60)
        if (!frames)
            return String(minutes).padStart(2, "0") + ":" + ss
        const hh = String(Math.floor(minutes / 60)).padStart(2, "0")
        const mm = String(minutes % 60).padStart(2, "0")
        const ff = String(frame % nominalFps).padStart(2, "0")
        return hh + ":" + mm + ":" + ss + ":" + ff
    }

    TimelineSelection {
        id: selection
        store: view.store
        links: view.links
        clipsById: view.clipsById
    }

    /**
     * Selects the cue just saved by the subtitles workspace.
     * @param {string} clipId The saved occurrence ID.
     */
    function selectSubtitle(clipId) {
        selection.select(clipId, false, false)
        timeline.contentY = 0
    }

    /** Cuts the selected clips at the current playhead in one history operation. */
    function splitSelectedClips() {
        contextMenus.closeClip()
        store.splitClips(selection.clipIds, Math.round(preview.positionUs))
    }

    /** Copies the selected clips to the playhead and selects the copies. */
    function duplicateSelectedClips() {
        contextMenus.closeClip()
        const copies = Array.from(store.duplicateClips(selection.clipIds, Math.round(preview.positionUs)))
        if (copies.length)
            selection.explicitIds = copies
    }

    /**
     * Captures the selected clips and optionally removes them in one history operation.
     * @param {boolean} cut Whether to remove the originals after capturing them.
     */
    function copySelectedClips(cut) {
        contextMenus.closeClip()
        const snapshot = store.copyClips(selection.clipIds)
        if (!snapshot.projectId || (cut && !store.removeClips(selection.clipIds)))
            return
        clipClipboard = snapshot
        if (cut)
            selection.clear()
    }

    /** Inserts the captured clips at the playhead and selects the new occurrences. */
    function pasteClipsAtPlayhead() {
        contextMenus.closeClip()
        const copies = Array.from(store.pasteClips(clipClipboard, Math.round(preview.positionUs)))
        if (copies.length)
            selection.explicitIds = copies
    }

    /** Deletes selected clips, including linked members. */
    function deleteSelectedClip() {
        contextMenus.closeClip()
        selection.remove()
    }

    /** Links or unlinks the selection with one command. */
    function toggleClipLink() {
        contextMenus.closeClip()
        selection.toggleLink()
    }

    /**
     * Scales the timeline while keeping the time under the pointer in place.
     * @param {number} factor The multiplier for the current scale.
     * @param {number} viewportX The horizontal anchor inside the timeline viewport.
     */
    function zoomTimeline(factor, viewportX) {
        const anchor = Math.max(timeline.gutterWidth, Math.min(timeline.width, viewportX))
        const timeUs = timeline.timeAt(timeline.contentX + anchor)
        setZoomAt(zoomLevel * factor, timeUs, anchor)
    }

    /**
     * Scales and scrolls the viewport around a known project time.
     * @param {number} zoom The requested horizontal scale.
     * @param {number} timeUs The project time under the anchor, in microseconds.
     * @param {number} viewportX The horizontal anchor inside the timeline viewport.
     */
    function setZoomAt(zoom, timeUs, viewportX) {
        if (movingClips.draft || trimClipIds.length)
            return
        const anchor = Math.max(timeline.gutterWidth, Math.min(timeline.width, viewportX))
        zoomLevel = Math.max(0.25, Math.min(16, zoom))
        const origin = timeUs * timeline.pixelsPerSecond / 1000000 - (anchor - timeline.gutterWidth)
        timeline.contentX = Math.max(0, Math.min(timeline.contentWidth - timeline.width, origin))
    }

    /**
     * Seeks to a navigation point and brings it into the editable viewport.
     * @param {number} timeUs The project time in microseconds.
     */
    function jumpToPoint(timeUs) {
        preview.seek(timeUs)
        const x = timeUs * timeline.pixelsPerSecond / 1000000
        const width = timeline.width - timeline.gutterWidth
        if (x < timeline.contentX || x > timeline.contentX + width)
            timeline.contentX = Math.max(0, Math.min(timeline.contentWidth - timeline.width, x - width / 2))
    }

    /**
     * Marks a sequence boundary at the playhead for this editing session.
     * @param {boolean} fromStart Whether to set the start boundary.
     */
    function markRange(fromStart) {
        const timeUs = Math.max(0, Math.min(preview.durationUs, Math.round(preview.positionUs)))
        if (fromStart) {
            rangeInUs = timeUs
            if (rangeOutUs <= timeUs)
                rangeOutUs = -1
        } else {
            rangeOutUs = timeUs
            if (rangeInUs >= timeUs)
                rangeInUs = -1
        }
    }

    /** Clears both temporary sequence marks. */
    function clearRange() {
        rangeInUs = -1
        rangeOutUs = -1
    }

    /** Returns the visible playhead position, or the center of the editable viewport. */
    function zoomAnchor() {
        const x = timeline.gutterWidth + preview.positionUs * timeline.pixelsPerSecond / 1000000 - timeline.contentX
        return x >= timeline.gutterWidth && x <= timeline.width ? x : (timeline.gutterWidth + timeline.width) / 2
    }

    /**
     * Finds the nearby playhead or clip edge in the allowed range of a gesture.
     * @param {number} timeUs The unsnapped project time.
     * @param {Array<string>} ignored Occurrences being edited together.
     * @param {number} minimumUs The earliest legal time.
     * @param {number} maximumUs The latest legal time.
     * @returns {number} The snapped time, or the original time outside the snapping distance.
     */
    function snapTime(timeUs, ignored, minimumUs = 0, maximumUs = Number.MAX_SAFE_INTEGER) {
        if (!snapEnabled)
            return timeUs
        let nearest = timeUs
        let bestDistance = 6 * 1000000 / timeline.pixelsPerSecond
        const playhead = preview.positionUs
        if (playhead >= minimumUs && playhead <= maximumUs && Math.abs(playhead - timeUs) < bestDistance) {
            nearest = playhead
            bestDistance = Math.abs(playhead - timeUs)
        }
        for (const clip of clips) {
            if (ignored.includes(clip.id))
                continue
            for (const edge of [clip.inUs, clip.outUs]) {
                const distance = Math.abs(edge - timeUs)
                if (edge >= minimumUs && edge <= maximumUs && distance < bestDistance) {
                    nearest = edge
                    bestDistance = distance
                }
            }
        }
        return nearest
    }

    /**
     * Converts a bin drag into the same request used for a clip move.
     * @param {Object} asset Bin media and stream metadata.
     * @param {point} scenePosition Pointer position in the window.
     * @returns {Object} The drop request.
     */
    function assetRequest(asset, scenePosition) {
        const position = timeline.contentItem.mapFromItem(null, scenePosition.x, scenePosition.y)
        const kinds = Array.from(asset.streams || [], stream => stream.kind)
        return movingClips.request(asset.id, kinds, true, snapTime(timeline.timeAt(position.x), []), position, true)
    }

    /**
     * Shows the eventual placement of a dragged media item.
     * @param {Object} asset Bin media and stream metadata.
     * @param {point} scenePosition Pointer position in the window.
     */
    function previewAssetDrop(asset, scenePosition) {
        movingClips.updateDraft(assetRequest(asset, scenePosition))
    }

    /**
     * Commits the asset drop if the release is inside the timeline.
     * @param {string} assetId Bin asset ID.
     * @param {point} scenePosition Release position in the window.
     */
    function dropAsset(assetId, scenePosition) {
        const asset = assetsById[assetId]
        if (asset)
            movingClips.commit(assetRequest(asset, scenePosition))
        else
            movingClips.clearDraft()
    }

    /** Clears the timeline overlay when the bin drag is canceled. */
    function cancelAssetDrop() {
        movingClips.clearDraft()
    }

    /**
     * Adds a track and scrolls the viewport to the new lane.
     * @param {string} kind Media kind of the new track.
     */
    function addTrack(kind) {
        if (store.addTrack(kind)) {
            Qt.callLater(() => {
                timeline.contentY = kind === "video" ? 0 : Math.max(0, timeline.contentHeight - timeline.height)
            })
        }
    }

    TimelineContextMenus {
        id: contextMenus
        anchors.fill: parent
        theme: view.theme
        store: view.store
        lanes: view.lanes
        clipSelected: view.selectionEditable
        clipLinkAction: view.clipLinkAction
        clipCount: Object.keys(selection.selectedById).length
        clipCanSplit: contextMenus.clipOpened && Boolean(view.store.canSplitClips?.(selection.clipIds,
            Math.round(view.preview.positionUs)))
        splitSequence: view.splitSequence
        splitShortcutText: view.splitShortcutText
        onSplitClipRequested: view.splitSelectedClips()
        clipCanDuplicate: view.selectionEditable && typeof view.store.duplicateClips === "function"
        duplicateSequence: view.duplicateSequence
        duplicateShortcutText: view.duplicateShortcutText
        onDuplicateClipRequested: view.duplicateSelectedClips()
        clipboardShortcutsEnabled: view.clipboardShortcutsEnabled
        clipCanCopy: view.hasClipSelection && typeof view.store.copyClips === "function"
        clipCanPaste: Boolean(view.clipClipboard) && typeof view.store.pasteClips === "function"
        onCopyClipRequested: cut => view.copySelectedClips(cut)
        onPasteClipRequested: view.pasteClipsAtPlayhead()
        linkSequence: view.linkSequence
        deleteSequence: view.deleteSequence
        backspaceSequence: view.backspaceSequence
        linkShortcutText: view.linkShortcutText
        deleteShortcutText: view.deleteShortcutText
        onDeleteClipRequested: view.deleteSelectedClip()
        onToggleClipLinkRequested: view.toggleClipLink()
    }

    ColumnLayout {
        anchors.fill: parent
        anchors.margins: 1
        spacing: 0

        RowLayout {
            Layout.fillWidth: true
            spacing: 0

            EditorPanelHeading { theme: view.theme; text: qsTrId("editor.timeline.title") }
            ToolButton {
                objectName: "timelineSnapButton"
                text: qsTrId("editor.timeline.snap")
                checkable: true
                checked: view.snapEnabled
                onToggled: view.snapEnabled = checked
            }
            ToolButton {
                id: tracksButton
                objectName: "timelineTracksButton"
                text: qsTrId("editor.timeline.tracks")
                onClicked: tracksMenu.open()

                EditorMenu {
                    id: tracksMenu
                    y: tracksButton.height
                    theme: view.theme

                    EditorMenu.Command {
                        objectName: "addVideoTrackMenuItem"
                        text: qsTrId("editor.timeline.addVideoTrack")
                        onTriggered: view.addTrack("video")
                    }
                    EditorMenu.Command {
                        objectName: "addAudioTrackMenuItem"
                        text: qsTrId("editor.timeline.addAudioTrack")
                        onTriggered: view.addTrack("audio")
                    }
                }
            }
            TimelineNavigation {
                id: navigation
                store: view.store
                theme: view.theme
                markers: view.markers
                clips: view.clips
                positionUs: view.preview.positionUs
                formatTime: view.timeLabel
                symbolFont: view.symbolFont
                shortcutsEnabled: view.navigationShortcutsEnabled
                onSeekRequested: timeUs => view.jumpToPoint(timeUs)
                durationUs: view.preview.durationUs
                rangeMarked: view.rangeInUs >= 0 || view.rangeOutUs >= 0
                onRangeMarkRequested: fromStart => view.markRange(fromStart)
                onRangeClearRequested: view.clearRange()
            }
            ToolButton {
                objectName: "timelineZoomOutButton"
                text: "−"
                Accessible.name: qsTrId("editor.timeline.zoomOut")
                enabled: view.zoomLevel > 0.25
                onClicked: view.zoomTimeline(0.8, view.zoomAnchor())
            }
            ToolButton {
                objectName: "timelineZoomInButton"
                text: "+"
                Accessible.name: qsTrId("editor.timeline.zoomIn")
                enabled: view.zoomLevel < 16
                onClicked: view.zoomTimeline(1.25, view.zoomAnchor())
            }
            Label {
                Layout.rightMargin: 12
                text: view.timeLabel(view.preview.positionUs, true)
                color: view.theme.text
                font.family: "monospace"
            }
        }

        Flickable {
            id: timeline
            objectName: "timelineScroll"
            readonly property int gutterWidth: view.compact ? 78 : 132
            readonly property int trackHeight: view.compact ? 42 : 34
            readonly property real pixelsPerSecond: Math.max(30, (width - gutterWidth) / 20) * view.zoomLevel
            readonly property real durationSeconds: Math.max(20,
                Math.max(view.preview.durationUs, view.lastMarkerUs) / 1000000 + 10)
            Layout.fillWidth: true
            Layout.fillHeight: true
            clip: true
            boundsBehavior: Flickable.StopAtBounds
            contentWidth: gutterWidth + durationSeconds * pixelsPerSecond
            contentHeight: ruler.height + Math.max(view.lanes.length, view.visualLanes.length) * trackHeight + 10
            readonly property real viewportStartUs: timeAt(contentX + gutterWidth)
            readonly property real viewportEndUs: timeAt(contentX + width)
            ScrollBar.horizontal: ScrollBar { }
            ScrollBar.vertical: ScrollBar { }

            PinchHandler {
                id: pinch
                target: null
                acceptedDevices: PointerDevice.TouchScreen | PointerDevice.TouchPad
                property real initialZoom: 1
                property real anchorUs: 0
                readonly property real viewportX: timeline.mapFromItem(null,
                    centroid.scenePosition.x, centroid.scenePosition.y).x

                onActiveChanged: {
                    if (active) {
                        timeline.cancelFlick()
                        initialZoom = view.zoomLevel
                        const x = Math.max(timeline.gutterWidth, Math.min(timeline.width, viewportX))
                        anchorUs = timeline.timeAt(timeline.contentX + x)
                    }
                }
                onUpdated: {
                    if (active)
                        view.setZoomAt(initialZoom * activeScale, anchorUs, viewportX)
                }
            }

            WheelHandler {
                id: zoomWheel
                target: null
                acceptedModifiers: Qt.ControlModifier
                onWheel: event => {
                    const delta = event.angleDelta.y || event.pixelDelta.y
                    if (delta)
                        view.zoomTimeline(delta > 0 ? 1.25 : 0.8, zoomWheel.point.position.x)
                }
            }

            /**
             * Converts a horizontal content coordinate to project time.
             * @param {number} contentX Horizontal position including the gutter.
             * @returns {number} The nonnegative time in microseconds.
             */
            function timeAt(contentX) {
                return Math.max(0, Math.round((contentX - gutterWidth) * 1000000 / pixelsPerSecond))
            }

            MouseArea {
                id: scrubArea
                objectName: "timelineScrubArea"
                width: timeline.contentWidth
                height: Math.max(timeline.contentHeight, timeline.height)
                acceptedButtons: Qt.LeftButton
                preventStealing: scrubbing
                property bool scrubbing: false

                /**
                 * Updates the playhead from the pointer without editing any clips.
                 * @param {number} contentX Pointer position in timeline content.
                 */
                function scrub(contentX) {
                    if (contentX >= timeline.contentX + timeline.gutterWidth)
                        view.preview.seek(timeline.timeAt(contentX))
                }

                onPressed: mouse => {
                    if (mouse.x < timeline.contentX + timeline.gutterWidth) {
                        mouse.accepted = false
                        return
                    }
                    scrubbing = mouse.source === Qt.MouseEventNotSynthesized
                    if (scrubbing) {
                        if (mouse.y >= ruler.height)
                            selection.clear()
                        scrub(mouse.x)
                    }
                }
                onPositionChanged: mouse => {
                    if (pressed && scrubbing)
                        scrub(mouse.x)
                }
                onReleased: scrubbing = false
                onCanceled: scrubbing = false
                onClicked: mouse => {
                    if (mouse.source !== Qt.MouseEventNotSynthesized) {
                        if (mouse.y >= ruler.height)
                            selection.clear()
                        scrub(mouse.x)
                    }
                }
            }

            Column {
                width: timeline.contentWidth

                TimelineRuler {
                    id: ruler
                    width: timeline.contentWidth
                    theme: view.theme
                    compact: view.compact
                    scrollX: timeline.contentX
                    viewportWidth: timeline.width
                    gutterWidth: timeline.gutterWidth
                    pixelsPerSecond: timeline.pixelsPerSecond
                    markers: view.markers
                    formatTime: view.timeLabel
                    nextSubtitleStartUs: view.nextSubtitleStartUs
                    rangeInUs: view.rangeInUs
                    rangeOutUs: view.rangeOutUs
                    onMarkerActivated: timeUs => view.jumpToPoint(timeUs)
                }

                Repeater {
                    model: view.lanes
                    Rectangle {
                        id: lane
                        required property int index
                        required property var modelData
                        width: timeline.contentWidth
                        height: timeline.trackHeight
                        readonly property int visualRow: view.visualLanes.findIndex(row => row.id === modelData.id
                            && row.kind === modelData.kind)
                        readonly property real visualY: ruler.height + visualRow * timeline.trackHeight
                        opacity: visualRow < 0 ? 0 : 1
                        color: visualRow % 2 ? view.theme.bg : view.theme.surface
                        transform: Translate { y: lane.visualY - lane.y }

                        TimelineTrackHeader {
                            id: trackHeader
                            x: timeline.contentX
                            width: timeline.gutterWidth
                            height: lane.height
                            z: 2
                            theme: view.theme
                            store: view.store
                            trackId: lane.modelData.id
                            locked: Boolean(lane.modelData.locked)
                            symbolFont: view.symbolFont
                            outputEnabled: lane.modelData.outputEnabled !== false
                            trackName: view.visualLanes[lane.visualRow]?.label || lane.modelData.label || (lane.modelData.kind === "video"
                                ? qsTrId("editor.timeline.video") : lane.modelData.kind === "audio"
                                ? qsTrId("editor.timeline.audio") : qsTrId("editor.timeline.subtitles"))
                            dropTarget: Boolean(trackId) && movingClips.trackId === trackId
                            onRenameStarted: view.activeTrackHeader = trackHeader
                            onContextRequested: scenePosition => contextMenus.openTrack(trackHeader, scenePosition)
                        }

                        Repeater {
                            model: view.clipsByTrack[lane.modelData.id] || []
                            TimelineClip {
                                required property var modelData
                                clipData: modelData
                                assetName: modelData.content?.kind && view.store.subtitleText
                                    ? view.store.subtitleText(modelData.content) || qsTrId("editor.subtitle.unavailable")
                                    : modelData.content?.text || view.assetsById[modelData.assetId]?.name || ""
                                timelineMedia: view.timelineMedia
                                sourceDurationUs: view.assetsById[modelData.assetId]?.streams?.find(
                                    stream => stream.index === modelData.streamIndex)?.durationUs || 0
                                viewportStartUs: timeline.viewportStartUs
                                viewportEndUs: timeline.viewportEndUs
                                inViewport: lane.visualY < timeline.contentY + timeline.height
                                    && lane.visualY + lane.height > timeline.contentY
                                opacity: movingClips.hides(modelData) ? 0 : 1
                                kind: lane.modelData.kind
                                theme: view.theme
                                store: view.store
                                compact: view.compact
                                selected: Boolean(selection.selectedById[modelData.id])
                                selectionIds: selection.clipIds
                                snapEdge: view.snapTime
                                editEdge: view.editEdge
                                offsetUs: view.trimClipIds.includes(modelData.id) ? view.editOffsetUs : 0
                                pointerRegion: timeline.contentItem
                                pointerBoundaryX: timeline.contentX + timeline.gutterWidth
                                gutterWidth: timeline.gutterWidth
                                pixelsPerSecond: timeline.pixelsPerSecond
                                height: lane.height - 6
                                onSelectedByUser: (additive, preserve) => {
                                    selection.select(modelData.id, additive, preserve)
                                    view.forceActiveFocus(Qt.MouseFocusReason)
                                }
                                onContextRequested: scenePosition => contextMenus.openClip(scenePosition)
                                onDraftChanged: (edge, deltaUs, contentPosition, movedVertically, clipIds) => {
                                    if (edge === 0)
                                        movingClips.updateDraft(movingClips.request(modelData.id, [kind], false,
                                            view.snapTime(modelData.inUs + deltaUs, Object.keys(selection.selectedById)),
                                            contentPosition, movedVertically, selection.clipIds))
                                    else {
                                        view.editEdge = edge
                                        view.trimClipIds = Array.from(clipIds)
                                        view.editOffsetUs = deltaUs
                                    }
                                }
                                onDraftFinished: {
                                    movingClips.clearDraft()
                                    view.editOffsetUs = 0
                                    view.trimClipIds = []
                                }
                                onEditCommitted: (edge, deltaUs, contentPosition, movedVertically) => {
                                    if (edge === 0)
                                        movingClips.commit(movingClips.request(modelData.id, [kind], false,
                                            view.snapTime(modelData.inUs + deltaUs, Object.keys(selection.selectedById)),
                                            contentPosition, movedVertically, selection.clipIds))
                                    else
                                        view.store.trimClip(modelData.id, edge < 0,
                                            (edge < 0 ? modelData.inUs : modelData.outUs) + deltaUs, selection.clipIds)
                                }
                            }
                        }
                    }
                }
            }

            Label {
                visible: view.clips.length === 0 && !movingClips.placement
                x: timeline.contentX + timeline.gutterWidth
                y: ruler.height
                width: Math.max(0, timeline.width - timeline.gutterWidth)
                height: Math.max(0, timeline.height - y)
                text: qsTrId("editor.timeline.empty")
                color: view.theme.muted
                horizontalAlignment: Text.AlignHCenter
                verticalAlignment: Text.AlignVCenter
                elide: Text.ElideRight
            }

            TimelineMovePreview {
                id: movingClips
                x: timeline.contentX
                width: timeline.width
                height: timeline.contentHeight
                clip: true
                z: 1
                viewport: timeline
                store: view.store
                theme: view.theme
                lanes: view.lanes
                visualLanes: view.visualLanes
                clipsById: view.clipsById
                media: view.timelineMedia
                assetsById: view.assetsById
                rulerHeight: ruler.height
                trackHeight: timeline.trackHeight
                gutterWidth: timeline.gutterWidth
                pixelsPerSecond: timeline.pixelsPerSecond
            }

            Rectangle {
                z: 2
                objectName: "timelinePlayhead"
                readonly property real positionX: timeline.gutterWidth
                    + view.preview.positionUs * timeline.pixelsPerSecond / 1000000
                visible: positionX >= timeline.contentX + timeline.gutterWidth
                x: positionX
                width: 1
                height: Math.max(timeline.contentHeight, timeline.height)
                color: view.theme.playhead
            }
        }
    }
}
