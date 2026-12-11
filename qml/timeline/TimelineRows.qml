pragma ComponentBehavior: Bound

import QtQuick
import "../components"
Column {
    id: rows
    required property Flickable group
    required property var timeline
    required property var store
    required property var theme
    required property bool compact
    required property string symbolFont
    required property var timelineMedia
    required property var visualLanes
    required property TimelineData dataModel
    required property TimelineSelection selection
    required property TimelineInteraction interaction
    required property TimelineMovePreview movePreview
    required property TimelineContextMenus contextMenus

    signal renameStarted(TimelineTrackHeader header)
    signal focusRequested()
    // Update the loaded range in blocks so playback scrolling does not revisit every clip on every frame.
    readonly property real blockUs: 128 * 1000000 / timeline.pixelsPerSecond
    readonly property real loadStartUs: Math.floor(timeline.viewportStartUs / blockUs) * blockUs
    readonly property real loadEndUs: Math.ceil(timeline.viewportEndUs / blockUs) * blockUs
    width: timeline.contentWidth
    /** @returns {?TimelineTrackHeader} The current delegate for the selected track. */
    function selectedTrackHeader() {
        const index = group.tracks.findIndex(lane => lane.id === selection.trackId)
        return trackRows.itemAt(index)?.header
    }
    Repeater {
        id: trackRows
        model: rows.group.tracks
        Rectangle {
            id: lane
            required property int index
            required property var modelData
            property alias header: trackHeader
            width: rows.timeline.contentWidth
            height: rows.visualLanes[visualRow]?.height ?? rows.group.lanes[index]?.height ?? 0
            readonly property int visualRow: rows.visualLanes.findIndex(row => row.id === modelData.id
                && row.kind === modelData.kind)
            readonly property real visualY: rows.visualLanes[visualRow]?.top ?? y
            readonly property bool selected: Boolean(modelData.id) && rows.selection.selectedTrack?.id === modelData.id
            readonly property bool groupStart: visualRow > 0 && rows.visualLanes[visualRow - 1]?.kind !== modelData.kind
            readonly property var clips: rows.dataModel.clipsByTrack[modelData.id] || []
            objectName: "timelineLane-" + modelData.id
            opacity: visualRow < 0 ? 0 : 1
            color: trackHeader.acceptsSource ? trackHeader.hintColor
                : selected ? Qt.tint(rows.theme.panel, Qt.rgba(rows.theme.accent.r, rows.theme.accent.g, rows.theme.accent.b, 0.18))
                : visualRow % 2 ? rows.theme.panel : Qt.darker(rows.theme.surface, 1.12)
            border.color: selected ? rows.theme.accent : trackHeader.acceptsSource ? trackHeader.kindColor : rows.theme.line
            transform: Translate { y: lane.visualY - lane.y }
            Rectangle {
                width: parent.width
                height: 2
                visible: lane.groupStart && !lane.selected
                color: rows.theme.bg
            }
            TimelineTrackHeader {
                id: trackHeader
                x: rows.timeline.contentX
                width: rows.timeline.gutterWidth
                height: lane.height
                z: 2
                theme: rows.theme
                store: rows.store
                trackId: lane.modelData.id
                kind: lane.modelData.kind
                clipCount: lane.clips.length
                selected: lane.selected
                acceptsSource: rows.timeline.dropGesture.hints.eligible.has(trackId || kind)
                draftTarget: Boolean(trackId) && !lane.modelData.quran
                    && !rows.timeline.dropGesture.draft && trackId === rows.dataModel.draftTrackId
                locked: Boolean(lane.modelData.locked)
                symbolFont: rows.symbolFont
                phonePortrait: rows.timeline.phonePortrait
                outputEnabled: lane.modelData.outputEnabled !== false
                trackName: rows.visualLanes[lane.visualRow]?.label || lane.modelData.label || (lane.modelData.kind === "video"
                    ? qsTrId("editor.timeline.video") : lane.modelData.kind === "audio"
                    ? qsTrId("editor.timeline.audio") : qsTrId("editor.timeline.subtitles"))
                dropTarget: Boolean(trackId) && rows.timeline.dropGesture.trackId === trackId
                onSelectedByUser: {
                    rows.selection.toggleTrack(trackId)
                    rows.focusRequested()
                }
                onRenameStarted: rows.renameStarted(trackHeader)
                onContextRequested: scenePosition => rows.contextMenus.openTrack(trackHeader, scenePosition)
                VerticalResizeHandle {
                    objectName: "trackResize-" + trackHeader.trackId
                    enabled: Boolean(trackHeader.trackId) && !trackHeader.editing
                    accent: rows.theme.accent
                    onResizeTo: height => rows.timeline.laneGeometry.resize(trackHeader.trackId, trackHeader.kind, height)
                    onReleased: rows.group.returnToBounds()
                }
            }
            Repeater {
                model: lane.clips
                Loader {
                    id: clipSlot
                    required property var modelData
                    active: (modelData.inUs <= rows.loadEndUs && modelData.outUs >= rows.loadStartUs)
                        || Boolean(rows.selection.selectedById[modelData.id])
                    sourceComponent: TimelineClip {
                        clipData: clipSlot.modelData
                        reviewResolved: Boolean(clipData.reviewed)
                        assetName: rows.dataModel.clipName(clipData)
                        timelineMedia: rows.timelineMedia
                        sourceDurationUs: rows.dataModel.sourceDuration(clipData)
                        viewportStartUs: rows.timeline.viewportStartUs
                        viewportEndUs: rows.timeline.viewportEndUs
                        inViewport: Boolean(lane) && lane.visualY < rows.group.contentY + rows.group.height
                            && lane.visualY + lane.height > rows.group.contentY
                        opacity: endUs <= startUs || rows.movePreview.hides(clipData) ? 0 : lane?.modelData.outputEnabled === false ? 0.42 : 1
                        kind: lane.modelData.kind
                        quranTrack: Boolean(lane.modelData.quran)
                        quranFont: rows.timeline.quranFont
                        theme: rows.theme
                        store: rows.store
                        compact: rows.compact
                        selected: Boolean(lane?.selected || rows.selection.selectedById[clipData.id]
                            || rows.selection.selectedById[clipData.audioClipId])
                        selectionIds: rows.selection.clipIds
                        snapEdge: rows.interaction.snapTime
                        editEdge: rows.interaction.editEdge
                        trimAudio: rows.interaction.trimClipIds.includes(clipData.audioClipId) ? rows.dataModel.clipsById[clipData.audioClipId] : null
                        offsetUs: trimAudio || rows.interaction.trimClipIds.includes(clipData.id) ? rows.interaction.editOffsetUs : 0
                        pointerRegion: rows.timeline.contentItem
                        pointerBoundaryX: rows.timeline.contentX + rows.timeline.gutterWidth
                        gutterWidth: rows.timeline.gutterWidth
                        pixelsPerSecond: rows.timeline.pixelsPerSecond
                        height: lane.height - 6
                        onSelectedByUser: (additive, preserve) => {
                            rows.selection.select(clipData.id, additive, preserve)
                            rows.focusRequested()
                        }
                        onContextRequested: scenePosition => rows.contextMenus.openClip(scenePosition, clipData.id)
                        onDraftChanged: (edge, deltaUs, contentPosition, movedVertically, clipIds) =>
                            rows.interaction.updateClip(clipData, kind, edge, deltaUs, contentPosition, movedVertically, clipIds)
                        onDraftFinished: rows.interaction.finishClip()
                        onEditCommitted: (edge, deltaUs, contentPosition, movedVertically) =>
                            rows.interaction.commitClip(clipData, kind, edge, deltaUs, contentPosition, movedVertically)
                    }
                }
            }
        }
    }
}
