import QtQuick
import QtQuick.Controls

TextArea {
    id: area
    padding: 8
    rightPadding: 16
    hoverEnabled: true
    selectionColor: Qt.alpha(palette.highlight, 0.3)
    selectedTextColor: palette.windowText
    background: AppFieldBackground { control: area; implicitHeight: 48 }
}
