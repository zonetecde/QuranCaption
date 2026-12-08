pragma ComponentBehavior: Bound

import QtQuick
import QtQuick.Controls
import QtQuick.Layouts
import "../timeline"

ColumnLayout {
    id: workspace

    required property var editor
    required property var shortcuts

    readonly property alias workflowIndex: workflowTabs.currentIndex
    readonly property alias timeline: timeline
    readonly property alias mediaBin: panelGrid.mediaBin
    readonly property alias programMonitor: panelGrid.programMonitor
    readonly property alias subtitleEditor: panelGrid.subtitleEditor
    readonly property alias translationEditor: panelGrid.translationEditor

    component WorkspaceTab: TabButton {
        id: tab
        implicitHeight: workspace.editor.compact ? 42 : 38
        contentItem: Label {
            text: tab.text
            color: tab.checked ? workspace.editor.theme.accent : workspace.editor.theme.muted
            horizontalAlignment: Text.AlignHCenter
            verticalAlignment: Text.AlignVCenter
            font.pixelSize: workspace.editor.compact ? 11 : 13
            wrapMode: Text.WordWrap
            elide: Text.ElideRight
        }
        background: Rectangle {
            color: tab.checked || tab.hovered ? workspace.editor.theme.elevated : workspace.editor.theme.surface
            border.color: tab.visualFocus ? workspace.editor.theme.accent : workspace.editor.theme.line
        }
    }

    anchors.fill: parent
    anchors.margins: workspace.editor.compact ? 6 : 10
    spacing: 6

    Label {
        Layout.fillWidth: true
        text: workspace.editor.project ? workspace.editor.project.title : ""
        color: workspace.editor.theme.text
        font.pixelSize: workspace.editor.compact ? 17 : 20
        font.weight: Font.DemiBold
        elide: Text.ElideRight
    }

    TabBar {
        id: workflowTabs
        objectName: "editorWorkflowTabs"
        Layout.fillWidth: true
        spacing: 2
        background: Rectangle { color: workspace.editor.theme.bg }

        WorkspaceTab { objectName: "videoEditorTab"; text: qsTrId("editor.workspace.videoEditor") }
        WorkspaceTab { objectName: "subtitlesEditorTab"; text: qsTrId("editor.workspace.subtitlesEditor") }
        WorkspaceTab { objectName: "translationsTab"; text: qsTrId("editor.workspace.translations") }
        WorkspaceTab { objectName: "exportTab"; text: qsTrId("editor.workspace.export") }
    }

    EditorWorkspacePanels {
        id: panelGrid
        editor: workspace.editor
        workspaceIndex: workspaceTabs.currentIndex
        timeline: workspace.timeline
    }

    TimelineView {
        id: timeline
        parent: panelGrid
        nextSubtitleStartUs: workspace.editor.subtitleWorkspace ? panelGrid.subtitleEditor.nextStartUs : -1
        linkSequence: workspace.shortcuts.link.sequence
        splitSequence: workspace.shortcuts.split.sequence
        splitShortcutText: workspace.shortcuts.split.nativeText
        duplicateSequence: workspace.shortcuts.duplicate.sequence
        duplicateShortcutText: workspace.shortcuts.duplicate.nativeText
        deleteSequence: workspace.shortcuts.deleteClip.sequence
        backspaceSequence: workspace.shortcuts.backspace.sequence
        linkShortcutText: workspace.shortcuts.link.nativeText
        deleteShortcutText: workspace.shortcuts.deleteClip.nativeText + " / " + workspace.shortcuts.backspace.nativeText
        timelineMedia: workspace.editor.timelineMedia
        symbolFont: workspace.editor.symbolFont
        navigationShortcutsEnabled: workspace.editor.shortcutsAvailable
        clipboardShortcutsEnabled: workspace.editor.shortcutsAvailable
            && !(workspace.Window.activeFocusItem instanceof TextInput)
            && !(workspace.Window.activeFocusItem instanceof TextEdit)
        visible: !workspace.editor.exportWorkspace
        Layout.row: workspace.editor.sideBySide ? 0 : workspace.editor.subtitleWorkspace && !workspace.editor.subtitleMonitorBeside ? 2 : 1
        Layout.column: workspace.editor.sideBySide ? 1 : 0
        Layout.columnSpan: workspace.editor.videoWorkspace && !workspace.editor.compact ? 3 : workspace.editor.subtitleMonitorBeside ? 2 : 1
        Layout.fillWidth: true
        Layout.fillHeight: workspace.editor.sideBySide
        Layout.minimumHeight: workspace.editor.subtitleWorkspace && workspace.editor.height < 500 ? 94 : workspace.editor.compact ? 142 : 130
        Layout.preferredHeight: Math.min(workspace.editor.compact ? 190 : 236, workspace.editor.height * (workspace.editor.subtitleWorkspace ? 0.28 : 0.32))
        theme: workspace.editor.theme
        store: workspace.editor.store
        preview: workspace.editor.preview
        project: workspace.editor.project
        canvas: workspace.editor.canvas
        assets: workspace.editor.assets
        compact: workspace.editor.compact
    }

    TabBar {
        id: workspaceTabs
        visible: workspace.editor.videoWorkspace && workspace.editor.compact
        Layout.fillWidth: true
        currentIndex: 1
        spacing: 2
        background: Rectangle { color: workspace.editor.theme.bg }

        WorkspaceTab { objectName: "mediaTab"; text: qsTrId("editor.workspace.media") }
        WorkspaceTab { objectName: "workspaceTab"; text: qsTrId("editor.workspace.edit") }
        WorkspaceTab { objectName: "inspectorTab"; text: qsTrId("editor.inspector.title") }
    }
}
