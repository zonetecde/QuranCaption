pragma ComponentBehavior: Bound

import QtQuick
import QtQuick.Controls
import QtQuick.Layouts
import QtMultimedia

EditorPanel {
    id: monitor
    objectName: "monitor"

    required property var preview
    required property bool compact
    required property int clipCount
    required property real canvasRatio
    required property string canvasSize

    ColumnLayout {
        anchors.fill: parent
        anchors.margins: 1
        spacing: 0

        RowLayout {
            Layout.fillWidth: true
            spacing: 0

            EditorPanelHeading { theme: monitor.theme; text: qsTrId("editor.monitor.title") }
            Label {
                Layout.rightMargin: 12
                text: monitor.canvasSize
                color: monitor.theme.muted
            }
        }

        Rectangle {
            id: monitorArea
            Layout.fillWidth: true
            Layout.fillHeight: true
            color: monitor.theme.bg

            Rectangle {
                objectName: "programCanvas"
                anchors.centerIn: parent
                width: Math.max(0, Math.min(monitorArea.width - 24, (monitorArea.height - 20) * monitor.canvasRatio))
                height: width / monitor.canvasRatio
                color: monitor.theme.monitorCanvas
                border.color: monitor.theme.line

                VideoOutput {
                    objectName: "programVideo"
                    anchors.fill: parent
                    anchors.margins: 1
                    fillMode: VideoOutput.PreserveAspectFit
                    Component.onCompleted: monitor.preview.setVideoSink(videoSink)
                }
            }
        }

        Label {
            visible: monitor.clipCount === 0
            Layout.fillWidth: true
            Layout.preferredHeight: 29
            text: qsTrId("editor.monitor.empty")
            color: monitor.theme.muted
            horizontalAlignment: Text.AlignHCenter
            verticalAlignment: Text.AlignVCenter
        }

        RowLayout {
            Layout.fillWidth: true
            Layout.leftMargin: 8
            Layout.rightMargin: 8
            visible: monitor.clipCount > 0

            Button {
                objectName: "playbackButton"
                Layout.minimumHeight: monitor.compact ? 48 : 32
                text: monitor.preview.playing ? qsTrId("editor.monitor.pause") : qsTrId("editor.monitor.play")
                onClicked: monitor.preview.togglePlayback()
            }

            Slider {
                objectName: "playbackPosition"
                Layout.fillWidth: true
                Layout.minimumHeight: monitor.compact ? 48 : 32
                from: 0
                to: monitor.preview.durationUs
                value: monitor.preview.positionUs
                Accessible.name: qsTrId("editor.monitor.position")
                onMoved: monitor.preview.seek(Math.round(value))
            }
        }
    }
}
