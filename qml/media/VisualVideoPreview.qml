pragma ComponentBehavior: Bound
import QtQuick
import QtQuick.Controls
import QtMultimedia

Loader {
    id: preview
    required property var theme
    required property bool requested
    required property url videoUrl
    property bool loop: false
    signal failed()
    active: requested
    sourceComponent: VideoOutput {
        id: output
        property bool receivedFrame: false
        onSourceRectChanged: { if (sourceRect.width > 0 && sourceRect.height > 0) receivedFrame = true }
        fillMode: preview.loop ? VideoOutput.PreserveAspectCrop : VideoOutput.PreserveAspectFit
        visible: receivedFrame && player.mediaStatus !== MediaPlayer.EndOfMedia
        MediaPlayer {
            id: player
            objectName: "visualVideoPlayer"
            source: preview.videoUrl
            autoPlay: true
            loops: preview.loop ? MediaPlayer.Infinite : 1
            videoOutput: output
            audioOutput: AudioOutput { muted: true }
            onErrorOccurred: preview.failed()
        }
    }
    BusyIndicator {
        objectName: "visualPreviewSpinner"
        anchors.centerIn: parent
        z: 1
        width: 36; height: 36
        running: preview.requested && !preview.item?.receivedFrame
        visible: running
        Accessible.name: qsTrId("visual.previewLoading")
        palette.dark: preview.theme.text
        background: Rectangle { radius: width / 2; color: preview.theme.panel; opacity: 0.9 }
    }
}
