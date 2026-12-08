pragma ComponentBehavior: Bound

import QtQuick
import QtQuick.Controls
import "../components"

MenuBar {
    id: titleBar
    required property var host
    required property string symbolFont
    required property bool creationVisible

    readonly property alias newProjectAction: newProject
    readonly property alias libraryAction: openProjectLibrary
    readonly property alias projectMenuVisible: projectMenu.visible

    signal newProjectRequested()

    objectName: "projectTitleBar"
    spacing: 2

    background: Rectangle {
        implicitHeight: titleBar.host.titleBarHeight
        color: titleBar.host.theme.panel
    }

    contentItem: WindowChromeContent { chrome: titleBar }

    delegate: MenuBarItem {
        id: trigger
        objectName: "projectMenuButton"
        implicitHeight: titleBar.host.titleBarHeight
        leftPadding: 12
        rightPadding: 12
        hoverEnabled: true

        contentItem: Label {
            text: trigger.text
            font: trigger.font
            color: trigger.highlighted || trigger.hovered ? titleBar.host.theme.text : titleBar.host.theme.secondaryText
            verticalAlignment: Text.AlignVCenter
        }

        background: Rectangle {
            anchors.fill: parent
            anchors.margins: 3
            radius: 5
            color: trigger.highlighted || trigger.hovered ? titleBar.host.theme.elevated : "transparent"
        }
    }

    EditorMenu {
        id: projectMenu
        objectName: "projectMenu"
        title: qsTrId("project.menu.title")
        theme: titleBar.host.theme

        EditorMenu.Command {
            action: newProject
            shortcutText: newProjectShortcut.nativeText
        }
        EditorMenu.Command {
            action: openProjectLibrary
            shortcutText: projectLibraryShortcut.nativeText
        }
    }

    Action {
        id: newProject
        text: qsTrId("project.new")
        onTriggered: titleBar.newProjectRequested()
    }

    Shortcut {
        id: newProjectShortcut
        sequences: [StandardKey.New]
        enabled: !titleBar.creationVisible
        onActivated: newProject.trigger()
    }

    Action {
        id: openProjectLibrary
        text: qsTrId("project.library.open")
        enabled: titleBar.host.projectOpen
        onTriggered: titleBar.host.store.closeProject()
    }

    Shortcut {
        id: projectLibraryShortcut
        sequence: "Ctrl+H"
        enabled: openProjectLibrary.enabled && !titleBar.creationVisible
        onActivated: openProjectLibrary.trigger()
    }

    Shortcut {
        sequences: [StandardKey.Undo]
        enabled: titleBar.host.projectOpen && titleBar.host.store.canUndo && !titleBar.creationVisible && !titleBar.host.subtitleInputActive
        onActivated: titleBar.host.store.undo()
    }

    Shortcut {
        sequences: [StandardKey.Redo]
        enabled: titleBar.host.projectOpen && titleBar.host.store.canRedo && !titleBar.creationVisible && !titleBar.host.subtitleInputActive
        onActivated: titleBar.host.store.redo()
    }
}
