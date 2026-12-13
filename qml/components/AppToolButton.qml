import QtQuick
import QtQuick.Controls

ToolButton {
    id: tool
    hoverEnabled: true
    opacity: enabled ? 1 : 0.5
    background: Rectangle {
        implicitWidth: 32
        implicitHeight: 32
        radius: 6
        color: tool.checked || tool.down || tool.hovered ? tool.palette.alternateBase : "transparent"
        border.width: tool.visualFocus || tool.checked ? 1 : 0
        border.color: tool.palette.highlight
    }
}
