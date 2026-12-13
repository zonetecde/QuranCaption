pragma ComponentBehavior: Bound

import QtQuick
import QtQuick.Layouts
import QtMultimedia

Rectangle {
    id: monitorArea
    required property var theme
    required property var preview
    required property bool smallPreview
    required property real canvasRatio
    required property size canvasResolution
    required property color canvasBackground

    Layout.fillWidth: true
    Layout.fillHeight: true
    color: monitorArea.theme.bg

    Rectangle {
        objectName: "programCanvas"
        anchors.centerIn: parent
        width: Math.max(0, Math.min(monitorArea.width - (monitorArea.smallPreview ? 8 : 0),
            (monitorArea.height - (monitorArea.smallPreview ? 6 : 0)) * monitorArea.canvasRatio))
        height: width / monitorArea.canvasRatio
        color: monitorArea.canvasBackground

        VideoOutput {
            objectName: "programVideo"
            anchors.fill: parent
            fillMode: VideoOutput.PreserveAspectFit
            Component.onCompleted: monitorArea.preview.setVideoSink(videoSink)
        }

        Image {
            objectName: "programSubtitle"
            anchors.fill: parent
            source: monitorArea.preview.subtitleSource || ""
            sourceSize: monitorArea.canvasResolution
            cache: false
            fillMode: Image.PreserveAspectFit
        }
    }
}
