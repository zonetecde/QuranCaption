pragma ComponentBehavior: Bound

import QtQuick
import QtQuick.Controls
import QtQuick.Layouts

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
    required property var linkSequence
    required property var deleteSequence
    required property var backspaceSequence
    required property string linkShortcutText
    required property string deleteShortcutText

    readonly property var clips: Array.from(project.clips || [])
    readonly property var links: Array.from(project.avLinks || [])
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
    readonly property string clipLinkAction: selection.linkAction
    readonly property bool contextMenuOpen: contextMenus.opened || tracksMenu.visible || Boolean(activeTrackHeader?.editing)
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
            id: track.id, kind: track.kind, label: names?.[track.id] || store.trackName(track.id)
        }))
        const video = named.filter(track => track.kind === "video").reverse()
        const audio = named.filter(track => track.kind === "audio")
        return [{ id: "", kind: "subtitle" }]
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
        const seconds = Math.floor(timeUs / 1000000)
        const ss = String(seconds % 60).padStart(2, "0")
        const minutes = Math.floor(seconds / 60)
        if (!frames)
            return String(minutes).padStart(2, "0") + ":" + ss
        const fps = canvas.fpsNum / canvas.fpsDen || 30
        const ff = Math.floor((timeUs % 1000000) * fps / 1000000)
        const hh = String(Math.floor(minutes / 60)).padStart(2, "0")
        const mm = String(minutes % 60).padStart(2, "0")
        return hh + ":" + mm + ":" + ss + ":" + String(ff).padStart(2, "0")
    }

    TimelineSelection {
        id: selection
        store: view.store
        links: view.links
        clipsById: view.clipsById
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
     * Converts a bin drag into the same request used for a clip move.
     * @param {Object} asset Bin media and stream metadata.
     * @param {point} scenePosition Pointer position in the window.
     * @returns {Object} The drop request.
     */
    function assetRequest(asset, scenePosition) {
        const position = timeline.contentItem.mapFromItem(null, scenePosition.x, scenePosition.y)
        const kinds = Array.from(asset.streams || [], stream => stream.kind)
        return movingClips.request(asset.id, kinds, true, timeline.timeAt(position.x), position, true)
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
        store: view.store
        lanes: view.lanes
        clipSelected: view.hasClipSelection
        clipLinkAction: view.clipLinkAction
        clipCount: Object.keys(selection.selectedById).length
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
                id: tracksButton
                objectName: "timelineTracksButton"
                text: qsTrId("editor.timeline.tracks")
                onClicked: tracksMenu.open()

                Menu {
                    id: tracksMenu
                    y: tracksButton.height
                    popupType: Popup.Item

                    MenuItem {
                        objectName: "addVideoTrackMenuItem"
                        text: qsTrId("editor.timeline.addVideoTrack")
                        onTriggered: view.addTrack("video")
                    }
                    MenuItem {
                        objectName: "addAudioTrackMenuItem"
                        text: qsTrId("editor.timeline.addAudioTrack")
                        onTriggered: view.addTrack("audio")
                    }
                }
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
            readonly property real pixelsPerSecond: Math.max(30, (width - gutterWidth) / 20)
            readonly property real durationSeconds: Math.max(20, view.preview.durationUs / 1000000 + 10)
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

                Rectangle {
                    id: ruler
                    objectName: "timelineRuler"
                    readonly property int firstTick: Math.max(0, Math.floor(timeline.contentX
                        / (timeline.pixelsPerSecond * 5)))
                    width: timeline.contentWidth
                    height: view.compact ? 26 : 22
                    color: view.theme.elevated

                    Repeater {
                        model: Math.ceil(timeline.width / (timeline.pixelsPerSecond * 5)) + 1
                        Label {
                            id: tick
                            required property int index
                            readonly property int seconds: (ruler.firstTick + index) * 5
                            x: timeline.gutterWidth + 5 + seconds * timeline.pixelsPerSecond
                            y: (ruler.height - height) / 2
                            text: view.timeLabel(seconds * 1000000, false)
                            color: view.theme.muted
                            font.family: "monospace"
                            font.pixelSize: 11
                        }
                    }

                    Rectangle {
                        x: timeline.contentX
                        width: timeline.gutterWidth
                        height: ruler.height
                        color: ruler.color
                    }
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
                            trackName: view.visualLanes[lane.visualRow]?.label || lane.modelData.label || (lane.modelData.kind === "video"
                                ? qsTrId("editor.timeline.video") : lane.modelData.kind === "audio"
                                ? qsTrId("editor.timeline.audio") : qsTrId("editor.timeline.subtitles"))
                            dropTarget: Boolean(trackId) && movingClips.trackId === trackId
                            onRenameStarted: view.activeTrackHeader = trackHeader
                            onRenameRequested: contextMenus.openTrack(trackHeader,
                                trackHeader.mapToItem(view, 0, trackHeader.height))
                        }

                        Repeater {
                            model: view.clipsByTrack[lane.modelData.id] || []
                            TimelineClip {
                                required property var modelData
                                clipData: modelData
                                assetName: view.assetsById[modelData.assetId]?.name || ""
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
                                onContextRequested: scenePosition => contextMenus.openClip(
                                    view.mapFromItem(null, scenePosition.x, scenePosition.y))
                                onDraftChanged: (edge, deltaUs, contentPosition, movedVertically, clipIds) => {
                                    if (edge === 0)
                                        movingClips.updateDraft(movingClips.request(modelData.id, [kind], false,
                                            modelData.inUs + deltaUs, contentPosition, movedVertically, selection.clipIds))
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
                                            modelData.inUs + deltaUs, contentPosition, movedVertically, selection.clipIds))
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
