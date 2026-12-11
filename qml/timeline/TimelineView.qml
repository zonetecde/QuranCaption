pragma ComponentBehavior: Bound

import QtQuick
import "../components"

EditorPanel {
    id: view
    objectName: "timeline"
    implicitHeight: layout.starterHeight
    required property var store
    required property var preview
    required property var project
    required property var assets
    required property bool compact
    property bool phonePortrait: false
    property bool phoneCaptions: false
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
    readonly property TimelineToolbar toolbar: layout.toolbar
    readonly property TimelineViewport timeline: layout.timeline
    property alias snapEnabled: layout.snapEnabled
    property alias zoomLevel: layout.zoomLevel
    property bool navigationShortcutsEnabled: true
    property bool clipboardShortcutsEnabled: true
    property alias clipClipboard: actions.clipClipboard
    property real nextSubtitleStartUs: -1
    property alias subtitleDraft: dataModel.subtitleDraft
    readonly property alias subtitleDraftTrackId: dataModel.draftTrackId
    property alias rangeInUs: layout.rangeInUs
    property alias rangeOutUs: layout.rangeOutUs
    readonly property string projectId: project.id || ""
    readonly property string starterProjectId: timeline.starterProjectId
    readonly property var exportRange: rangeInUs >= 0 && rangeOutUs > rangeInUs && rangeOutUs <= preview.durationUs
        ? { inUs: rangeInUs, outUs: rangeOutUs } : null
    onProjectIdChanged: {
        toolbar.clearRange()
        clipClipboard = null
        selection.clear()
    }
    readonly property bool hasClipSelection: selection.clipIds.length > 0
    readonly property string selectedTrackId: selection.selectedTrack?.id ?? ""
    readonly property bool selectionEditable: hasClipSelection && (typeof store.canEditClips !== "function"
        || store.canEditClips(selection.clipIds))
    readonly property string clipLinkAction: selection.linkAction
    readonly property var selectedSubtitle: {
        const clip = selection.clipIds.length === 1 ? dataModel.clipsById[selection.clipIds[0]] : null
        return clip?.content?.kind ? clip : null
    }
    readonly property bool contextMenuOpen: contextMenus.opened || toolbar.popupOpen
        || Boolean(activeTrackHeader?.editing)
    property TimelineTrackHeader activeTrackHeader
    Keys.enabled: navigationShortcutsEnabled && !contextMenuOpen && Boolean(selection.selectedTrack)
    Keys.onPressed: event => timeline.navigation.handleTrackKey(event)
    readonly property alias subtitleReview: dataModel.review
    readonly property var clips: dataModel.clips
    readonly property var links: dataModel.links
    readonly property var markers: dataModel.markers
    readonly property real lastMarkerUs: dataModel.lastMarkerUs
    readonly property var assetsById: dataModel.assetsById
    readonly property var clipsById: dataModel.clipsById
    readonly property var clipsByTrack: dataModel.clipsByTrack
    readonly property var lanes: dataModel.lanes
    readonly property var visualLanes: timeline.visualLanes
    property alias editEdge: interaction.editEdge
    property alias editOffsetUs: interaction.editOffsetUs
    property alias trimClipIds: interaction.trimClipIds
    readonly property var makeLanes: dataModel.makeLanes
    readonly property var timeLabel: dataModel.timeLabel
    readonly property var splitSelectedClips: actions.splitSelectedClips
    readonly property var duplicateSelectedClips: actions.duplicateSelectedClips
    readonly property var copySelectedClips: actions.copySelectedClips
    readonly property var pasteClipsAtPlayhead: actions.pasteClipsAtPlayhead
    readonly property var deleteSelectedClip: actions.deleteSelectedClip
    readonly property var toggleClipLink: actions.toggleClipLink
    readonly property var zoomTimeline: timeline.navigation.zoomTimeline
    readonly property var setZoomAt: timeline.navigation.setZoomAt
    readonly property var jumpToPoint: timeline.navigation.jumpToPoint
    readonly property var markRange: toolbar.markRange
    readonly property var clearRange: toolbar.clearRange
    readonly property var zoomAnchor: timeline.navigation.zoomAnchor
    readonly property var snapTime: interaction.snapTime
    readonly property var assetRequest: interaction.assetRequest
    readonly property var previewAssetDrop: interaction.previewAssetDrop
    readonly property var dropAsset: interaction.dropAsset
    readonly property var cancelAssetDrop: interaction.cancelAssetDrop
    readonly property var addTrack: timeline.navigation.addTrack
    /** @param {string} clipId The newly saved cue to select and reveal. */
    function selectSubtitle(clipId) {
        selection.select(clipId, false, false)
        Qt.callLater(timeline.navigation.revealTrack, dataModel.clipsById[clipId]?.trackId)
    }
    TimelineData {
        id: dataModel
        store: view.store
        project: view.project
        draftTrackId: subtitleDraft && project && view.nextSubtitleStartUs >= 0 && view.preview.positionUs > view.nextSubtitleStartUs
            ? store.previewSubtitleTrack?.(view.nextSubtitleStartUs, Math.round(view.preview.positionUs), view.selectedTrackId) ?? "" : ""
        assets: view.assets
        canvas: view.canvas
    }
    TimelineInteraction {
        id: interaction
        store: view.store
        preview: view.preview
        snapEnabled: view.snapEnabled
        timeline: view.timeline
        movingClips: view.timeline?.dropGesture ?? null
        dataModel: dataModel
        selection: selection
    }
    TimelineClipActions {
        id: actions
        store: view.store
        preview: view.preview
        selection: selection
        contextMenus: contextMenus
    }
    TimelineSelection {
        id: selection
        store: view.store
        links: dataModel.links
        clipsById: dataModel.clipsById
        lanes: dataModel.lanes
    }
    TimelineEditorMenus {
        id: contextMenus
        anchors.fill: parent
        view: view
        selection: selection
        actions: actions
    }

    TimelineLayout {
        id: layout
        view: view
        dataModel: dataModel
        selection: selection
        interaction: interaction
        contextMenus: contextMenus
    }
}
