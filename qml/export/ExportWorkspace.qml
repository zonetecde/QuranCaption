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

    signal requested(string format)

    ColumnLayout {
        anchors.fill: parent
        anchors.margins: 12

        Flow {
            Layout.fillWidth: true
            spacing: 8

            Repeater {
                model: [
                    {id: "video", text: qsTrId("editor.export.video"), available: workspace.videoAvailable},
                    {id: "srt", text: qsTrId("editor.export.srt"), available: workspace.subtitleAvailable},
                    {id: "vtt", text: qsTrId("editor.export.vtt"), available: workspace.subtitleAvailable},
                    {id: "chapters", text: qsTrId("editor.export.chapters"), available: workspace.chaptersAvailable}
                ]

                AppButton {
                    required property var modelData
                    objectName: "export-" + modelData.id
                    text: modelData.text
                    enabled: modelData.available
                    onClicked: workspace.requested(modelData.id)
                }
            }
        }

        Item { Layout.fillHeight: true }
    }
}
