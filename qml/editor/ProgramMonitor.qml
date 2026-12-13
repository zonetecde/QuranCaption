pragma ComponentBehavior: Bound

import QtQuick
import QtQuick.Controls
import QtQuick.Dialogs
import QtQuick.Layouts
import "../components"
import "../media"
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
    property var timeLabel
    property bool smallPreview: false
    property bool phoneCaptions: false
    property Item previewSlot
    readonly property int seekStepSeconds: 3
    readonly property bool canSeek: preview.durationUs > 0 && typeof preview.seek === "function"
    readonly property int transportHeight: phoneCaptions || (compact && !smallPreview) ? 48 : smallPreview ? 32 : 40
    readonly property bool exportingFrame: frameDestination.visible

    signal errorRequested(string message)
    signal propertiesRequested()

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

        SourcePanelHeader {
            visible: !monitor.phoneCaptions
            theme: monitor.theme
            title: qsTrId("editor.monitor.title")
            currentText: monitor.smallPreview ? "" : monitor.canvasSize
            symbolFont: monitor.symbolFont
            options: [
                {value: "properties", text: qsTrId("media.source.properties")},
                {value: "frame", text: qsTrId("editor.monitor.exportFrame"),
                    enabled: monitor.clipCount > 0 && !monitor.exportingFrame && typeof monitor.preview.saveFrame === "function"}
            ]
            onChosen: value => value === "frame" ? monitor.exportFrame() : monitor.propertiesRequested()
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

        Rectangle {
            visible: monitor.clipCount > 0
            Layout.fillWidth: true
            implicitHeight: transport.implicitHeight
            color: monitor.theme.bg
            topLeftRadius: 12
            topRightRadius: 12
            MonitorTransport {
                id: transport
                anchors.fill: parent
                anchors.leftMargin: 8
                anchors.rightMargin: 8
                preview: monitor.preview
                transportHeight: monitor.transportHeight
                showSeekButtons: !monitor.smallPreview || monitor.width >= 240
                canSeek: monitor.canSeek
                seekStepSeconds: monitor.seekStepSeconds
                phoneCaptions: monitor.phoneCaptions
                theme: monitor.theme
                symbolFont: monitor.symbolFont
                timeLabel: monitor.timeLabel
                onSeekRequested: direction => monitor.seekRelative(direction)
            }
        }
    }
}
