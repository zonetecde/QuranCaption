pragma ComponentBehavior: Bound

import QtQuick
import QtQuick.Controls
import QtQuick.Layouts

Popup {
    id: toast

    required property AppTheme theme
    property string message
    property string icon
    property string symbolFont
    property int position: Qt.AlignBottom | Qt.AlignHCenter
    property int duration: 3500
    property color accentColor: theme.accent
    property real bottomOffset: 0

    popupType: Popup.Item
    z: 100
    modal: false
    focus: false
    closePolicy: Popup.NoAutoClose
    margins: 12
    padding: 12
    width: Math.min(implicitWidth, 440, Math.max(0, (parent?.width ?? 0) - 2 * margins))
    x: position & Qt.AlignLeft ? margins
        : position & Qt.AlignRight ? parent.width - width - margins : (parent.width - width) / 2
    y: position & Qt.AlignTop ? margins
        : position & Qt.AlignVCenter ? (parent.height - height) / 2
        : Math.max(margins, parent.height - height - margins - bottomOffset)

    /**
     * Shows a message and restarts the dismissal timer.
     * @param {string} text The message to display.
     */
    function show(text) {
        if (!text)
            return
        message = text
        open()
        dismissal.restart()
        messageLabel.Accessible.announce(text)
    }

    onClosed: dismissal.stop()

    Timer {
        id: dismissal
        interval: toast.duration
        onTriggered: toast.close()
    }

    contentItem: RowLayout {
        spacing: 8

        Label {
            visible: toast.icon.length > 0 && toast.symbolFont.length > 0
            text: toast.icon
            font.family: toast.symbolFont
            font.pixelSize: 20
            color: toast.accentColor
            Accessible.ignored: true
        }

        Label {
            id: messageLabel
            Layout.fillWidth: true
            text: toast.message
            textFormat: Text.PlainText
            wrapMode: Text.Wrap
            color: toast.theme.text
        }
    }

    background: Rectangle {
        radius: 6
        color: toast.theme.surface
        border.color: toast.accentColor
    }
}
