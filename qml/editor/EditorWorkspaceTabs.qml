pragma ComponentBehavior: Bound

import QtQuick
import QtQuick.Controls
import QtQuick.Layouts

TabBar {
    id: tabs

    required property var theme
    property string symbolFont
    readonly property string tabIcons: ApplicationWindow.window?.filledIcons || symbolFont
    required property bool compact
    property bool touchLayout: false
    property bool videoPanels: false
    property int initialIndex: videoPanels ? 1 : 0

    objectName: videoPanels ? "" : "editorWorkflowTabs"
    implicitWidth: 0
    spacing: 4
    padding: 0
    horizontalPadding: touchLayout || videoPanels ? 0 : Math.max(0, (width - count * 170) / 2)
    background: Rectangle {
        color: tabs.theme.panel
    }
    // Let the repeater populate the bar before selecting the initial tab.
    Component.onCompleted: Qt.callLater(() => { tabs.currentIndex = tabs.initialIndex })

    Repeater {
        model: tabs.videoPanels ? [
            { name: "mediaTab", symbol: "video_library", label: qsTrId("editor.workspace.media") },
            { name: "workspaceTab", symbol: "movie", label: qsTrId("editor.workspace.edit") },
            { name: "inspectorTab", symbol: "travel_explore", label: qsTrId("media.source.title") }
        ] : [
            { name: "videoEditorTab", symbol: "edit", label: qsTrId("editor.workspace.videoEditor"),
                touchLabel: qsTrId("editor.workspace.edit") },
            { name: "subtitlesEditorTab", symbol: "subtitles", label: qsTrId("editor.workspace.subtitlesEditor"),
                touchLabel: qsTrId("editor.timeline.subtitles") },
            { name: "translationsTab", symbol: "translate", label: qsTrId("editor.workspace.translations") },
            { name: "exportTab", symbol: "upload_file", label: qsTrId("editor.workspace.export") }
        ]

        TabButton {
            id: tab
            required property var modelData
            objectName: modelData.name
            text: (tabs.touchLayout && modelData.touchLabel) || modelData.label
            implicitHeight: tabs.touchLayout ? 48 : 44
            width: (tabs.availableWidth - tabs.spacing * (tabs.count - 1)) / Math.max(1, tabs.count)
            padding: 2
            contentItem: Item {
                GridLayout {
                    id: caption
                    anchors.centerIn: parent
                    width: Math.min(implicitWidth, parent.width)
                    columns: tabs.touchLayout ? 1 : 2
                    columnSpacing: 8
                    rowSpacing: 0
                    Label {
                        visible: Boolean(tabs.tabIcons) && (tabs.touchLayout || tab.width >= 118)
                        Layout.alignment: Qt.AlignHCenter
                        text: tab.modelData.symbol
                        font.family: tabs.tabIcons
                        font.pixelSize: tabs.touchLayout ? 19 : 23
                        color: tab.checked ? tabs.theme.accent : tab.hovered ? tabs.theme.secondaryText : tabs.theme.muted
                        Accessible.ignored: true
                    }
                    Label {
                        Layout.fillWidth: true
                        horizontalAlignment: Text.AlignHCenter
                        text: tab.text
                        color: tab.checked ? tabs.theme.accent : tab.hovered ? tabs.theme.secondaryText : tabs.theme.muted
                        font.weight: Font.Medium
                        font.pixelSize: tabs.compact ? 12 : 13
                        elide: Text.ElideRight
                    }
                }
            }
            background: Rectangle {
                color: tab.down || (tab.hovered && !tab.checked) ? tabs.theme.surface : "transparent"
                border.width: tab.visualFocus ? 2 : 0
                border.color: tabs.theme.accent
                Rectangle {
                    anchors.horizontalCenter: parent.horizontalCenter
                    anchors.bottom: parent.bottom
                    width: Math.min(caption.implicitWidth + 32, parent.width)
                    height: 2
                    visible: tab.checked
                    color: tabs.theme.accent
                }
            }
        }
    }
}
