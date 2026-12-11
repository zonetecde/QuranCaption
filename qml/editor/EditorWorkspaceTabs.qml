pragma ComponentBehavior: Bound

import QtQuick
import QtQuick.Controls
import QtQuick.Layouts

TabBar {
    id: tabs

    required property var theme
    property string symbolFont
    required property bool compact
    property bool touchLayout: false
    property bool videoPanels: false
    property int initialIndex: videoPanels ? 1 : 0

    objectName: videoPanels ? "" : "editorWorkflowTabs"
    implicitWidth: 0
    spacing: 3
    padding: 4
    background: Rectangle {
        radius: 8
        color: tabs.theme.panel
        border.color: tabs.theme.line
    }
    // Let the repeater populate the bar before selecting the initial tab.
    Component.onCompleted: Qt.callLater(() => { tabs.currentIndex = tabs.initialIndex })

    Repeater {
        model: tabs.videoPanels ? [
            { name: "mediaTab", symbol: "video_library", label: qsTrId("editor.workspace.media") },
            { name: "workspaceTab", symbol: "movie", label: qsTrId("editor.workspace.edit") },
            { name: "inspectorTab", symbol: "travel_explore", label: qsTrId("media.source.title") }
        ] : [
            { name: "videoEditorTab", symbol: "movie", label: qsTrId("editor.workspace.videoEditor"),
                touchLabel: qsTrId("editor.workspace.edit") },
            { name: "subtitlesEditorTab", symbol: "closed_caption", label: qsTrId("editor.workspace.subtitlesEditor"),
                touchLabel: qsTrId("editor.timeline.subtitles") },
            { name: "translationsTab", symbol: "translate", label: qsTrId("editor.workspace.translations") },
            { name: "exportTab", symbol: "ios_share", label: qsTrId("editor.workspace.export") }
        ]

        TabButton {
            id: tab
            required property var modelData
            objectName: modelData.name
            text: (tabs.touchLayout && modelData.touchLabel) || modelData.label
            implicitHeight: tabs.touchLayout ? 48 : tabs.compact ? 42 : 38
            width: (tabs.availableWidth - tabs.spacing * (tabs.count - 1)) / Math.max(1, tabs.count)
            padding: 2
            contentItem: Item {
                GridLayout {
                    anchors.centerIn: parent
                    width: Math.min(implicitWidth, parent.width)
                    columns: tabs.touchLayout ? 1 : 2
                    columnSpacing: 6
                    rowSpacing: 0
                    Label {
                        visible: Boolean(tabs.symbolFont) && (tabs.touchLayout || tab.width >= 118)
                        Layout.alignment: Qt.AlignHCenter
                        text: tab.modelData.symbol
                        font.family: tabs.symbolFont
                        font.pixelSize: 19
                        color: tab.checked ? tabs.theme.accent : tabs.theme.muted
                        Accessible.ignored: true
                    }
                    Label {
                        Layout.fillWidth: true
                        horizontalAlignment: Text.AlignHCenter
                        text: tab.text
                        color: tab.checked ? tabs.theme.text : tabs.theme.secondaryText
                        font.weight: tab.checked ? Font.DemiBold : Font.Normal
                        font.pixelSize: tabs.compact ? 12 : 13
                        elide: Text.ElideRight
                    }
                }
            }
            background: Rectangle {
                radius: 5
                color: tab.checked ? Qt.tint(tabs.theme.surface, Qt.alpha(tabs.theme.accent, 0.13))
                    : tab.hovered ? tabs.theme.surface : "transparent"
                border.width: tab.visualFocus ? 2 : 0
                border.color: tabs.theme.accent
                Rectangle {
                    anchors.horizontalCenter: parent.horizontalCenter
                    anchors.bottom: parent.bottom
                    width: Math.min(24, parent.width)
                    height: 2
                    radius: 1
                    visible: tab.checked
                    color: tabs.theme.accent
                }
            }
        }
    }
}
