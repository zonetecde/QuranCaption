pragma ComponentBehavior: Bound
import QtQuick
import QtQuick.Controls
import QtQuick.Controls.impl

Button {
    id: button
    hoverEnabled: true
    horizontalPadding: 14
    verticalPadding: 8
    font.weight: Font.Medium
    opacity: enabled ? 1 : 0.5
    contentItem: IconLabel {
        spacing: button.spacing
        mirrored: button.mirrored
        display: button.display
        icon: button.icon
        text: button.text
        font: button.font
        color: button.highlighted ? button.palette.highlightedText : button.checked ? button.palette.brightText
            : button.hovered || button.visualFocus ? button.palette.windowText : button.palette.buttonText
    }
    scale: hovered && enabled && !flat && !down ? 1.025 : 1
    Behavior on scale { NumberAnimation { duration: 200; easing.type: Easing.OutCubic } }
    background: Rectangle {
        implicitHeight: 36
        implicitWidth: 60
        radius: 6
        color: button.highlighted ? (button.down ? Qt.darker(button.palette.highlight, 1.1) : button.palette.highlight)
            : button.down || button.hovered || button.checked ? button.palette.alternateBase
            : button.flat ? "transparent" : button.palette.window
        border.color: button.visualFocus || (button.hovered && !button.highlighted) ? button.palette.highlight
            : button.highlighted ? button.palette.highlightedText : button.flat ? "transparent" : button.palette.mid
        border.width: button.visualFocus ? 2 : 1
    }
}
