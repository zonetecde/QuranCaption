pragma ComponentBehavior: Bound

import QtQuick
import "../../components"
import QtQuick.Controls
import QtQuick.Layouts

RowLayout {
    id: transport

    required property var preview
    required property var theme
    property string symbolFont
    property var timeLabel
    required property int transportHeight
    required property bool showSeekButtons
    required property bool canSeek
    required property int seekStepSeconds
    property bool phoneCaptions: false

    signal seekRequested(int direction)

    component SeekButton: AppButton {
        id: step
        required property int direction
        Layout.minimumHeight: transport.transportHeight
        Layout.fillWidth: transport.phoneCaptions
        flat: true
        horizontalPadding: 6
        verticalPadding: 2
        implicitWidth: transport.phoneCaptions ? 48 : Math.max(28, implicitContentWidth + leftPadding + rightPadding)
        visible: transport.showSeekButtons
        enabled: transport.canSeek
        text: (direction < 0 ? "−" : "+") + transport.seekStepSeconds
        Accessible.name: (direction < 0 ? qsTrId("editor.monitor.seekBackward")
            : qsTrId("editor.monitor.seekForward")).arg(transport.seekStepSeconds)
        ToolTip.visible: hovered
        ToolTip.text: Accessible.name
        onClicked: transport.seekRequested(direction)
    }

    spacing: 4

    component Timecode: Label {
        visible: !transport.phoneCaptions && transport.width >= 400 && Boolean(transport.timeLabel)
        font.family: transport.theme.monoFamily
        font.pixelSize: 11
        color: transport.theme.secondaryText
    }

    Timecode { text: visible ? transport.timeLabel(transport.preview.positionUs, false) : "" }

    SeekButton { objectName: "previousFrameButton"; direction: -1 }

    AppButton {
        objectName: "playbackButton"
        Layout.minimumHeight: transport.transportHeight
        Layout.fillWidth: transport.phoneCaptions
        implicitWidth: Math.max(28, implicitContentWidth + leftPadding + rightPadding)
        implicitHeight: transport.phoneCaptions ? transport.transportHeight : Math.max(
            implicitBackgroundHeight + topInset + bottomInset, implicitContentHeight + topPadding + bottomPadding)
        topInset: transport.phoneCaptions ? 7 : 0
        bottomInset: topInset
        flat: true
        horizontalPadding: 6
        verticalPadding: 2
        font.family: transport.symbolFont || Qt.application.font.family
        font.pixelSize: transport.symbolFont ? 22 : 13
        Accessible.name: transport.preview.playing ? qsTrId("editor.monitor.pause") : qsTrId("editor.monitor.play")
        text: transport.symbolFont ? (transport.preview.playing ? "pause" : "play_arrow") : Accessible.name
        ToolTip.visible: hovered || visualFocus
        ToolTip.text: Accessible.name
        onClicked: transport.preview.togglePlayback()
    }

    SeekButton { objectName: "nextFrameButton"; direction: 1 }

    Slider {
        id: positionSlider
        objectName: "playbackPosition"
        visible: !transport.phoneCaptions
        Layout.fillWidth: true
        Layout.minimumHeight: transport.transportHeight
        from: 0
        to: transport.preview.durationUs
        value: transport.preview.positionUs
        background: Rectangle {
            x: positionSlider.leftPadding
            y: (positionSlider.height - height) / 2
            width: positionSlider.availableWidth
            implicitWidth: 120
            height: 4; radius: 2
            color: transport.theme.surface
            Rectangle {
                anchors.left: positionSlider.mirrored ? undefined : parent.left
                anchors.right: positionSlider.mirrored ? parent.right : undefined
                width: parent.width * positionSlider.position
                height: parent.height; radius: 2
                color: transport.theme.accent
            }
        }
        handle: Rectangle {
            x: positionSlider.leftPadding + positionSlider.visualPosition * (positionSlider.availableWidth - width)
            y: (positionSlider.height - height) / 2
            implicitWidth: 10; implicitHeight: 10; radius: 5
            color: transport.theme.accent
            border.width: positionSlider.visualFocus ? 1 : 0
            border.color: transport.theme.text
        }
        Accessible.name: qsTrId("editor.monitor.position")
        onMoved: transport.preview.seek(Math.round(value))
    }
    Timecode { text: visible ? transport.timeLabel(transport.preview.durationUs, false) : "" }
}
