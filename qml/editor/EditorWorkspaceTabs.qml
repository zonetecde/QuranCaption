pragma ComponentBehavior: Bound

import QtQuick
import QtQuick.Controls

TabBar {
    id: tabs

    required property var theme
    required property bool compact
    property bool touchLayout: false
    property bool videoPanels: false
    property int initialIndex: videoPanels ? 1 : 0

    objectName: videoPanels ? "" : "editorWorkflowTabs"
    spacing: 2
    background: Rectangle { color: tabs.theme.bg }
    // Let the repeater populate the bar before selecting the initial tab.
    Component.onCompleted: Qt.callLater(() => { tabs.currentIndex = tabs.initialIndex })

    Repeater {
        model: tabs.videoPanels ? [
            { name: "mediaTab", label: qsTrId("editor.workspace.media") },
            { name: "workspaceTab", label: qsTrId("editor.workspace.edit") },
            { name: "inspectorTab", label: qsTrId("editor.inspector.title") }
        ] : [
            { name: "videoEditorTab", label: qsTrId("editor.workspace.videoEditor"),
                touchLabel: qsTrId("editor.workspace.edit") },
            { name: "subtitlesEditorTab", label: qsTrId("editor.workspace.subtitlesEditor"),
                touchLabel: qsTrId("editor.timeline.subtitles") },
            { name: "translationsTab", label: qsTrId("editor.workspace.translations") },
            { name: "exportTab", label: qsTrId("editor.workspace.export") }
        ]

        TabButton {
            id: tab
            required property var modelData
            objectName: modelData.name
            text: (tabs.touchLayout && modelData.touchLabel) || modelData.label
            implicitHeight: tabs.touchLayout ? 48 : tabs.compact ? 42 : 38
            contentItem: Label {
                text: tab.text
                color: tab.checked ? tabs.theme.accent : tabs.theme.muted
                horizontalAlignment: Text.AlignHCenter
                verticalAlignment: Text.AlignVCenter
                font.pixelSize: tabs.compact ? 11 : 13
                wrapMode: Text.WordWrap
                elide: Text.ElideRight
            }
            background: Rectangle {
                anchors.centerIn: tab
                width: tab.width
                height: tabs.touchLayout ? 34 : tab.height
                radius: tabs.touchLayout ? 5 : 0
                color: tab.checked || tab.hovered ? tabs.theme.elevated : tabs.touchLayout ? "transparent" : tabs.theme.surface
                border.color: tab.visualFocus ? tabs.theme.accent : tabs.touchLayout ? "transparent" : tabs.theme.line
            }
        }
    }
}
