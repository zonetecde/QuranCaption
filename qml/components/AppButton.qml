pragma ComponentBehavior: Bound
import QtQuick
import QtQuick.Controls

Button {
    id: button
    hoverEnabled: true
    horizontalPadding: 14
    verticalPadding: 8
    font.weight: Font.Medium
    background: Rectangle {
        implicitHeight: 36
        implicitWidth: 60
        radius: 8
        readonly property color fill: button.highlighted ? button.palette.highlight : button.palette.button
        color: !button.enabled ? button.palette.button : button.down ? Qt.darker(fill, 1.16)
            : button.hovered ? Qt.lighter(fill, 1.14) : button.flat ? "transparent" : fill
        border.color: button.visualFocus ? button.palette.highlight : button.highlighted || button.flat
            ? "transparent" : button.palette.mid
        border.width: button.visualFocus ? 2 : 1
    }
}
