pragma ComponentBehavior: Bound

import QtQuick
import QtQuick.Controls
import "../components"
import "../media"

MenuBar {
    id: titleBar
    required property var host
    required property string symbolFont
    required property bool creationVisible

    readonly property alias newProjectAction: newProject
    readonly property alias libraryAction: openProjectLibrary
    readonly property alias projectMenuVisible: projectMenu.visible
    readonly property bool dialogOpen: preferences.visible || properties.opened
    readonly property MediaPreferences preferences: MediaPreferences {
        parent: titleBar.host.contentItem
        z: 2
        symbolFont: titleBar.symbolFont
        mobile: titleBar.host.mobile
        projectOpen: titleBar.host.projectOpen
        settings: titleBar.host.userSettings
        credentials: titleBar.host.mediaSources?.credentials ?? null
        segmentation: titleBar.host.segmentation
        theme: titleBar.host.theme
        shortcuts: [{label: newProject.text, key: newProjectShortcut.nativeText},
            {label: openProjectLibrary.text, key: projectLibraryShortcut.nativeText},
            {label: qsTrId("edit.undo"), key: undoShortcut.nativeText},
            {label: qsTrId("edit.redo"), key: redoShortcut.nativeText}]
    }
    readonly property ProjectProperties properties: ProjectProperties {
        store: titleBar.host.store
        theme: titleBar.host.theme
    }

    signal newProjectRequested()

    objectName: "projectTitleBar"
    implicitHeight: contentItem.implicitHeight + topPadding + bottomPadding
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
            symbol: "add_circle_outline"
            shortcutText: newProjectShortcut.nativeText
        }
        EditorMenu.Command {
            action: openProjectLibrary
            symbol: "folder_open"
            shortcutText: projectLibraryShortcut.nativeText
        }
        EditorMenu.Command {
            symbol: "tune"
            action: Action {
                text: qsTrId("media.source.properties")
                enabled: titleBar.host.projectOpen && !titleBar.preferences.visible
                onTriggered: titleBar.properties.open()
            }
        }
        EditorMenu.Command {
            action: titleBar.preferencesAction
            symbol: "settings"
        }
    }

    Action {
        id: newProject
        enabled: !titleBar.preferences.visible
        text: qsTrId("project.new")
        onTriggered: titleBar.newProjectRequested()
    }

    Shortcut {
        id: newProjectShortcut
        sequences: [StandardKey.New]
        enabled: !titleBar.creationVisible && !titleBar.dialogOpen
        onActivated: newProject.trigger()
    }

    Action {
        id: openProjectLibrary
        text: qsTrId("project.library.open")
        enabled: titleBar.host.projectOpen && !titleBar.preferences.visible
        onTriggered: titleBar.host.store.closeProject()
    }

    Shortcut {
        id: projectLibraryShortcut
        sequence: "Ctrl+H"
        enabled: openProjectLibrary.enabled && !titleBar.creationVisible && !titleBar.dialogOpen
        onActivated: openProjectLibrary.trigger()
    }

    Shortcut {
        id: undoShortcut
        sequences: [StandardKey.Undo]
        enabled: titleBar.host.projectOpen && titleBar.host.store.canUndo && !titleBar.creationVisible && !titleBar.host.subtitleInputActive && !titleBar.dialogOpen
        onActivated: titleBar.host.store.undo()
    }

    Shortcut {
        id: redoShortcut
        sequences: [StandardKey.Redo]
        enabled: titleBar.host.projectOpen && titleBar.host.store.canRedo && !titleBar.creationVisible && !titleBar.host.subtitleInputActive && !titleBar.dialogOpen
        onActivated: titleBar.host.store.redo()
    }
    readonly property Action preferencesAction: Action {
        text: qsTrId("media.source.preferences")
        onTriggered: titleBar.preferences.show("")
    }
}
