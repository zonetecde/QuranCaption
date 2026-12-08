pragma ComponentBehavior: Bound

import QtQuick
import QtQuick.Controls
import QtQuick.Layouts

RowLayout {
    id: transport

    required property var preview
    required property int transportHeight
    required property bool showSeekButtons
    required property bool canSeek
    required property int seekStepSeconds

    signal seekRequested(int direction)

    component SeekButton: Button {
        id: step
        required property int direction
        Layout.minimumHeight: transport.transportHeight
        visible: transport.showSeekButtons
        enabled: transport.canSeek
        text: (direction < 0 ? "−" : "+") + transport.seekStepSeconds
        Accessible.name: (direction < 0 ? qsTrId("editor.monitor.seekBackward")
            : qsTrId("editor.monitor.seekForward")).arg(transport.seekStepSeconds)
        ToolTip.visible: hovered
        ToolTip.text: Accessible.name
        onClicked: transport.seekRequested(direction)
    }

    Layout.fillWidth: true
    Layout.leftMargin: 8
    Layout.rightMargin: 8

    SeekButton { objectName: "previousFrameButton"; direction: -1 }

    Button {
        objectName: "playbackButton"
        Layout.minimumHeight: transport.transportHeight
        text: transport.preview.playing ? qsTrId("editor.monitor.pause") : qsTrId("editor.monitor.play")
        onClicked: transport.preview.togglePlayback()
    }

    SeekButton { objectName: "nextFrameButton"; direction: 1 }

    Slider {
        objectName: "playbackPosition"
        Layout.fillWidth: true
        Layout.minimumHeight: transport.transportHeight
        from: 0
        to: transport.preview.durationUs
        value: transport.preview.positionUs
        Accessible.name: qsTrId("editor.monitor.position")
        onMoved: transport.preview.seek(Math.round(value))
    }
}
