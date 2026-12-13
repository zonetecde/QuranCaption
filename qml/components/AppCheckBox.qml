import QtQuick
import QtQuick.Controls

CheckBox {
    id: option
    spacing: 8
    opacity: enabled ? 1 : 0.5
    indicator: Rectangle {
        implicitWidth: 18
        implicitHeight: 18
        x: option.mirrored ? option.width - width - option.rightPadding : option.leftPadding
        y: option.topPadding + (option.availableHeight - height) / 2
        color: option.checked ? option.palette.highlight : option.palette.window
        radius: 6
        border.color: option.palette.highlight
        border.width: option.visualFocus || option.hovered ? 2 : 1
        Label {
            anchors.centerIn: parent
            text: option.checkState === Qt.PartiallyChecked ? "−" : "✓"
            visible: option.checkState !== Qt.Unchecked
            color: option.checked ? option.palette.highlightedText : option.palette.highlight
            font.weight: Font.Bold
            font.pixelSize: 13
        }
    }
}
