pragma ComponentBehavior: Bound

import QtQuick
import QtQuick.Controls
import QtQuick.Layouts
import "../components"

EditorPanel {
    id: workspace

    required property bool videoAvailable
    required property bool subtitleAvailable
    required property bool chaptersAvailable
    property string symbolFont

    signal requested(string format)

    ScrollView {
        id: scroll
        anchors.fill: parent
        anchors.margins: 12
        clip: true
        contentWidth: availableWidth
        ColumnLayout {
            width: Math.min(scroll.availableWidth, 420)
            x: (scroll.availableWidth - width) / 2
            spacing: 24
            EditorPanel.Heading {
                Layout.topMargin: 4
                symbol: "upload_file"
                title: qsTrId("editor.workspace.export")
            }
            GridLayout {
                Layout.fillWidth: true
                columns: width < 390 ? 1 : 2
                columnSpacing: 6
                rowSpacing: 6

                Repeater {
                    model: [
                        {id: "video", icon: "movie", text: qsTrId("editor.export.video"), available: workspace.videoAvailable},
                        {id: "srt", icon: "subtitles", text: qsTrId("editor.export.srt"), available: workspace.subtitleAvailable},
                        {id: "vtt", icon: "subtitles", text: qsTrId("editor.export.vtt"), available: workspace.subtitleAvailable},
                        {id: "chapters", icon: "schedule", text: qsTrId("editor.export.chapters"), available: workspace.chaptersAvailable}
                    ]

                    AppButton {
                        id: choice
                        required property var modelData
                        objectName: "export-" + modelData.id
                        text: modelData.text
                        enabled: modelData.available
                        Layout.fillWidth: true
                        Layout.preferredWidth: 1
                        Layout.minimumHeight: workspace.width < 600 ? 48 : 40
                        horizontalPadding: 12
                        verticalPadding: 8
                        background: Rectangle {
                            radius: 12
                            color: choice.down ? Qt.alpha(workspace.theme.accent, 0.1)
                                : Qt.alpha(workspace.theme.text, choice.hovered ? 0.1 : 0.05)
                            border.color: choice.visualFocus ? workspace.theme.accent
                                : Qt.alpha(workspace.theme.text, choice.hovered ? 0.2 : 0.1)
                        }
                        contentItem: RowLayout {
                            spacing: 8
                            Label {
                                visible: !!workspace.symbolFont
                                text: choice.modelData.icon
                                font.family: workspace.symbolFont
                                font.pixelSize: 22
                                color: workspace.theme.secondaryText
                            }
                            Label {
                                Layout.fillWidth: true
                                text: choice.text
                                font.pixelSize: 14
                                font.weight: Font.Medium
                                color: workspace.theme.text
                                wrapMode: Text.Wrap
                            }
                        }
                        onClicked: workspace.requested(modelData.id)
                    }
                }
            }
        }
    }
}
