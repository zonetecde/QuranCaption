pragma ComponentBehavior: Bound

import QtQuick
import QtQuick.Controls
import QtQuick.Dialogs
import QtQuick.Layouts
import QtMultimedia
import "../components"

EditorPanel {
    id: monitor
    objectName: "monitor"

    required property var preview
    required property bool compact
    required property int clipCount
    required property real canvasRatio
    property size canvasResolution: Qt.size(1280, 720)
    property color canvasBackground: theme.monitorCanvas
    required property string canvasSize
    property string symbolFont
    property bool smallPreview: false
    readonly property int seekStepSeconds: 3
    readonly property bool canSeek: preview.durationUs > 0 && typeof preview.seek === "function"
    readonly property int transportHeight: compact && !smallPreview ? 48 : 32
    readonly property bool exportingFrame: frameDestination.visible || frameError.visible

    /**
     * Moves the playhead by one seek step within the sequence.
     * @param {number} direction The direction, -1 for backward or 1 for forward.
     */
    function seekRelative(direction) {
        const targetUs = preview.positionUs + direction * seekStepSeconds * 1000000
        preview.seek(Math.max(0, Math.min(preview.durationUs, targetUs)))
    }

    /** Captures the program composition at project resolution before choosing a destination. */
    function exportFrame() {
        if (preview.playing)
            preview.togglePlayback()
        frameDestination.frame = preview.captureFrame()
        if (frameDestination.frame) {
            frameDestination.open()
        } else {
            frameError.text = qsTrId("editor.monitor.frameSaveError")
            frameError.open()
        }
    }

    FileDialog {
        id: frameDestination
        objectName: "frameExportDestination"
        property var frame: null
        title: qsTrId("editor.monitor.exportFrame")
        fileMode: FileDialog.SaveFile
        nameFilters: [qsTrId("editor.monitor.pngFilter")]
        defaultSuffix: "png"
        onAccepted: {
            const error = monitor.preview.saveFrame(frame, selectedFile)
            frame = null
            if (error) {
                frameError.text = error
                frameError.open()
            }
        }
        onRejected: frame = null
    }

    MessageDialog {
        id: frameError
        title: qsTrId("editor.monitor.exportFrame")
        buttons: MessageDialog.Ok
    }

    component SeekButton: Button {
        id: step
        required property int direction
        Layout.minimumHeight: monitor.transportHeight
        visible: !monitor.smallPreview || monitor.width >= 240
        enabled: monitor.canSeek
        text: (direction < 0 ? "−" : "+") + monitor.seekStepSeconds
        Accessible.name: (direction < 0 ? qsTrId("editor.monitor.seekBackward")
            : qsTrId("editor.monitor.seekForward")).arg(monitor.seekStepSeconds)
        ToolTip.visible: hovered
        ToolTip.text: Accessible.name
        onClicked: monitor.seekRelative(direction)
    }

    ColumnLayout {
        anchors.fill: parent
        anchors.margins: 1
        spacing: 0

        RowLayout {
            Layout.fillWidth: true
            spacing: 0

            EditorPanelHeading { theme: monitor.theme; text: qsTrId("editor.monitor.title") }
            ToolButton {
                objectName: "exportFrameButton"
                visible: !monitor.smallPreview && typeof monitor.preview.saveFrame === "function"
                enabled: monitor.clipCount > 0 && !monitor.exportingFrame
                text: monitor.symbolFont ? "photo_camera" : qsTrId("editor.monitor.exportFrame")
                font.family: monitor.symbolFont
                Accessible.name: qsTrId("editor.monitor.exportFrame")
                ToolTip.visible: hovered
                ToolTip.text: Accessible.name
                onClicked: monitor.exportFrame()
            }
            Label {
                Layout.rightMargin: 12
                visible: !monitor.smallPreview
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
                width: Math.max(0, Math.min(monitorArea.width - (monitor.smallPreview ? 8 : 24),
                    (monitorArea.height - (monitor.smallPreview ? 6 : 20)) * monitor.canvasRatio))
                height: width / monitor.canvasRatio
                color: monitor.canvasBackground
                border.color: monitor.theme.line

                VideoOutput {
                    objectName: "programVideo"
                    anchors.fill: parent
                    anchors.margins: 1
                    fillMode: VideoOutput.PreserveAspectFit
                    Component.onCompleted: monitor.preview.setVideoSink(videoSink)
                }

                Image {
                    objectName: "programSubtitle"
                    anchors.fill: parent
                    anchors.margins: 1
                    source: monitor.preview.subtitleSource || ""
                    sourceSize: monitor.canvasResolution
                    cache: false
                    fillMode: Image.PreserveAspectFit
                }
            }
        }

        Label {
            visible: !monitor.smallPreview && monitor.clipCount === 0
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

            SeekButton { objectName: "previousFrameButton"; direction: -1 }

            Button {
                objectName: "playbackButton"
                Layout.minimumHeight: monitor.transportHeight
                text: monitor.preview.playing ? qsTrId("editor.monitor.pause") : qsTrId("editor.monitor.play")
                onClicked: monitor.preview.togglePlayback()
            }

            SeekButton { objectName: "nextFrameButton"; direction: 1 }

            Slider {
                objectName: "playbackPosition"
                Layout.fillWidth: true
                Layout.minimumHeight: monitor.transportHeight
                from: 0
                to: monitor.preview.durationUs
                value: monitor.preview.positionUs
                Accessible.name: qsTrId("editor.monitor.position")
                onMoved: monitor.preview.seek(Math.round(value))
            }
        }
    }
}
