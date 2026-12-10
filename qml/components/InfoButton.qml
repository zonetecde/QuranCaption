pragma ComponentBehavior: Bound

import QtQuick
import QtQuick.Controls

ToolButton {
    id: info
    required property var theme
    required property string symbolFont
    required property string infoText
    readonly property alias bubble: tip
    implicitWidth: 44
    implicitHeight: 44
    text: symbolFont ? "info" : "ⓘ"
    background: Rectangle {
        radius: width / 2
        color: info.hovered || info.visualFocus ? info.theme.elevated : "transparent"
    }
    font.family: symbolFont
    font.pixelSize: 20
    hoverEnabled: true
    Accessible.description: infoText.replace(/<[^>]+>/g, "")
    onClicked: tip.open()
    onVisualFocusChanged: visualFocus ? tip.open() : dismiss.restart()
    onHoveredChanged: if (!hovered) dismiss.restart()
    onVisibleChanged: if (!visible) tip.close()

    Timer {
        interval: 1000
        running: info.hovered && info.visible && info.enabled
        onTriggered: tip.open()
    }
    Timer {
        id: dismiss
        interval: 120
        onTriggered: if (!info.hovered && !info.visualFocus && !textHover.hovered) tip.close()
    }

    ToolTip {
        id: tip
        popupType: Popup.Item
        parent: info
        z: 10000
        width: Math.min(320, Math.max(1, (info.Window.window?.width ?? 336) - 16))
        x: (parent.width - width) / 2
        y: -height
        margins: 8
        padding: 10
        text: info.infoText
        closePolicy: Popup.CloseOnEscape | Popup.CloseOnPressOutsideParent
        contentItem: Label {
            text: tip.text
            textFormat: Text.StyledText
            wrapMode: Text.Wrap
            color: info.theme.text
            linkColor: info.theme.accent
            onLinkActivated: link => Qt.openUrlExternally(link)
            HoverHandler {
                id: textHover
                onHoveredChanged: if (!hovered) dismiss.restart()
            }
        }
        background: Rectangle {
            radius: 5
            color: info.theme.elevated
            border.color: info.theme.muted
        }
    }
}
