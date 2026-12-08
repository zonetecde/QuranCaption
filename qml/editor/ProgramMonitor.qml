pragma ComponentBehavior: Bound

import QtQuick
import QtQuick.Controls
import QtQuick.Dialogs
import QtQuick.Layouts
import "../components"
import "monitor"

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
    property bool phoneCaptions: false
    property Item previewSlot
    readonly property int seekStepSeconds: 3
    readonly property bool canSeek: preview.durationUs > 0 && typeof preview.seek === "function"
    readonly property int transportHeight: phoneCaptions || (compact && !smallPreview) ? 48 : 32
    readonly property bool exportingFrame: frameDestination.visible

    signal errorRequested(string message)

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
        if (frameDestination.frame)
            frameDestination.open()
        else
            errorRequested(qsTrId("editor.monitor.frameSaveError"))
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
            if (error)
                monitor.errorRequested(error)
        }
        onRejected: frame = null
    }

    ColumnLayout {
        anchors.fill: parent
        anchors.margins: 1
        spacing: 0

        RowLayout {
            visible: !monitor.phoneCaptions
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

        Item {
            id: canvasPane
            visible: !monitor.phoneCaptions
            Layout.fillWidth: true
            Layout.fillHeight: true
        }

        ProgramCanvas {
            parent: monitor.previewSlot ?? canvasPane
            anchors.fill: parent
            theme: monitor.theme
            preview: monitor.preview
            smallPreview: monitor.smallPreview
            canvasRatio: monitor.canvasRatio
            canvasResolution: monitor.canvasResolution
            canvasBackground: monitor.canvasBackground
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

        MonitorTransport {
            visible: monitor.clipCount > 0
            preview: monitor.preview
            transportHeight: monitor.transportHeight
            showSeekButtons: !monitor.smallPreview || monitor.width >= 240
            canSeek: monitor.canSeek
            seekStepSeconds: monitor.seekStepSeconds
            phoneCaptions: monitor.phoneCaptions
            onSeekRequested: direction => monitor.seekRelative(direction)
        }
    }
}
