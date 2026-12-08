pragma ComponentBehavior: Bound

import QtQuick

MouseArea {
    id: grip
    required property color accent
    property real referenceHeight: parent.height
    signal resizeTo(real height)
    property real pressY
    property real pressHeight

    anchors.left: parent.left
    anchors.right: parent.right
    anchors.bottom: parent.bottom
    height: 8
    hoverEnabled: true
    preventStealing: true
    cursorShape: Qt.SizeVerCursor
    onPressed: mouse => {
        pressY = mapToItem(null, mouse.x, mouse.y).y
        pressHeight = referenceHeight
    }
    onPositionChanged: mouse => {
        if (pressed)
            resizeTo(pressHeight + mapToItem(null, mouse.x, mouse.y).y - pressY)
    }

    Rectangle {
        anchors.left: parent.left
        anchors.right: parent.right
        anchors.bottom: parent.bottom
        height: 2
        visible: grip.containsMouse || grip.pressed
        color: grip.accent
    }
}
