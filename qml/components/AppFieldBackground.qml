import QtQuick

Rectangle {
    required property var control
    implicitHeight: 36
    implicitWidth: 100
    radius: 8
    color: control.palette.window
    border.color: control.activeFocus || control.hovered ? control.palette.highlight : control.palette.mid
}
