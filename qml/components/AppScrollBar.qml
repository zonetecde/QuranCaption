import QtQuick
import QtQuick.Controls

ScrollBar {
    id: bar
    padding: 0
    implicitWidth: horizontal ? 0 : 8
    implicitHeight: horizontal ? 10 : 0
    contentItem: Rectangle {
        implicitWidth: 8
        implicitHeight: 10
        radius: 4
        color: bar.pressed || bar.hovered ? bar.palette.buttonText : bar.palette.midlight
        opacity: bar.size < 1 ? 1 : 0
    }
    background: Rectangle { radius: 4; color: bar.palette.window; visible: bar.size < 1 }
}
