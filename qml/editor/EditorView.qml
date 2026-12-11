pragma ComponentBehavior: Bound

import QtQuick
import QtQuick.Controls
import "../subtitles"

Item {
    id: editorView

    required property var project
    required property var store
    required property var preview
    required property var theme
    property var timelineMedia: null
    property string symbolFont
    property string quranFont
    readonly property alias reading: reading
    Keys.forwardTo: [reading]
    SubtitleReadingSession { id: reading; editor: editorView }
    property bool mobile: false
    property bool videoExportAvailable: false
    property bool subtitleExportAvailable: false
    property bool chapterExportAvailable: false

    readonly property bool videoWorkspace: workspace.workflowIndex === 0
    readonly property bool subtitleWorkspace: workspace.workflowIndex === 1
    readonly property bool translationWorkspace: workspace.workflowIndex === 2
    readonly property bool exportWorkspace: workspace.workflowIndex === 3

    readonly property bool compact: width < 800 || height < 420
    readonly property var canvas: project && project.canvas ? project.canvas : ({})
    readonly property real canvasRatio: canvas.width && canvas.height ? canvas.width / canvas.height : 16 / 9
    readonly property string canvasSize: canvas.width && canvas.height
        ? qsTrId("editor.canvas.dimensions").arg(canvas.width).arg(canvas.height) : "—"
    readonly property var assets: Array.from(project.assets || [])
    readonly property var exportRange: workspace.timeline.exportRange
    readonly property real errorToastBottomOffset: subtitleWorkspace ? workspace.timeline.height + 10 : 0
    readonly property bool subtitleInputActive: workspace.reviewing || workspace.subtitleEditor.inputActive || workspace.translationEditor.inputActive
        || ((videoWorkspace || subtitleWorkspace && !manualSegmentation) && (Window.activeFocusItem instanceof TextInput
            || Window.activeFocusItem instanceof TextEdit))
    readonly property bool seekShortcutsAvailable: shortcutsAvailable && workspace.programMonitor.canSeek
    readonly property bool shortcutsAvailable: shortcutsEnabled && !exportWorkspace && !workspace.mediaBin.choosingFile
        && !workspace.timeline.contextMenuOpen && !subtitleInputActive && !canvasOffer.visible && !workspace.programMonitor.exportingFrame
    property bool shortcutsEnabled: true
    property bool subtitleImportAvailable: false
    property var draggedAsset: null
    property point dragPosition

    signal srtImportRequested()
    property var userSettings: null
    property var segmentation
    property var mediaSources
    signal preferencesRequested(string provider)
    signal propertiesRequested()
    property string segmentationMode: project.segmentationMode ?? "ai"
    readonly property bool manualSegmentation: project.initialWorkflow !== "recitation"
        || segmentationMode === "manual"
    signal exportRequested(string format)
    signal errorRequested(string message)

    EditorShortcuts {
        id: editorShortcuts
        editor: editorView
        timeline: workspace.timeline
        programMonitor: workspace.programMonitor
        mediaBin: workspace.mediaBin
        subtitleEditor: workspace.subtitleEditor
    }

    EditorWorkspaceLayout {
        id: workspace
        editor: editorView
        shortcuts: editorShortcuts
    }

    CanvasOfferDialog {
        id: canvasOffer
        store: editorView.store
        theme: editorView.theme
    }

    Rectangle {
        objectName: "mediaDragPreview"
        visible: Boolean(editorView.draggedAsset)
        z: 1
        x: Math.max(0, Math.min(editorView.dragPosition.x + 14, editorView.width - width))
        y: Math.max(0, Math.min(editorView.dragPosition.y + 14, editorView.height - height))
        width: Math.min(220, dragName.implicitWidth + 20)
        height: 34
        radius: 4
        color: editorView.theme.elevated
        border.color: editorView.theme.accent

        Label {
            id: dragName
            anchors.fill: parent
            anchors.leftMargin: 10
            anchors.rightMargin: 10
            elide: Text.ElideRight
            verticalAlignment: Text.AlignVCenter
            color: editorView.theme.text
            text: editorView.draggedAsset?.title || editorView.draggedAsset?.name || ""
        }
    }
}
