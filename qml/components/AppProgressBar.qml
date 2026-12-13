import QtQuick
import QtQuick.Controls

ProgressBar {
    id: bar
    implicitHeight: 8
    background: Rectangle {
        implicitWidth: 120
        implicitHeight: 8
        color: bar.palette.mid
        radius: 4
    }
    contentItem: Item {
        clip: true
        Rectangle {
            id: fill
            width: parent.width * (bar.indeterminate ? 0.3 : bar.position)
            height: parent.height
            radius: 4
            color: bar.palette.highlight
            x: bar.indeterminate ? (parent.width + width) * travel - width : bar.mirrored ? parent.width - width : 0
            property real travel: 0
            NumberAnimation on travel {
                running: bar.visible && bar.indeterminate
                from: 0; to: 1; duration: 1100; loops: Animation.Infinite
            }
        }
    }
}
