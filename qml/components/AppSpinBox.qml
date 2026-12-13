pragma ComponentBehavior: Bound
import QtQuick
import QtQuick.Controls

SpinBox {
    id: offset
    required property var theme
    component Step: Rectangle {
        required property bool increment
        x: increment ? offset.width - width - 3 : 3
        y: offset.topInset + 3
        width: 30; height: offset.height - offset.topInset - offset.bottomInset - 6; radius: 5
        color: (increment ? offset.up.hovered : offset.down.hovered) ? offset.theme.elevated : offset.theme.panel
        Label { anchors.centerIn: parent; text: parent.increment ? "+" : "−"; color: offset.theme.secondaryText }
    }
    up.indicator: Step { increment: true }
    down.indicator: Step { increment: false }
    contentItem: TextInput {
        text: offset.displayText
        font: offset.font
        color: offset.palette.text
        selectionColor: offset.palette.highlight
        selectedTextColor: offset.palette.highlightedText
        horizontalAlignment: Text.AlignHCenter
        verticalAlignment: Text.AlignVCenter
        padding: 6
        clip: true
        readOnly: !offset.editable
        validator: offset.validator
        inputMethodHints: offset.inputMethodHints
    }
    Item {
        parent: offset.Window.window?.contentItem ?? null
        anchors.fill: parent
        z: 1
        visible: offset.activeFocus
        PointHandler {
            acceptedButtons: Qt.AllButtons
            onActiveChanged: {
                if (active && !offset.contains(offset.mapFromItem(parent, point.position)))
                    offset.focus = false
            }
        }
    }
    background: Rectangle {
        radius: 8
        color: offset.theme.surface
        border.color: offset.activeFocus || offset.hovered ? offset.theme.accent : offset.theme.line
    }
}
