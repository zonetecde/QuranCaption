pragma ComponentBehavior: Bound

import QtQuick
import QtQuick.Controls

ComboBox {
    id: combo
    required property var theme

    // Basic highlights the popup row on a dark surface. Keep its label light.
    palette.highlightedText: theme.text
    padding: 8
    spacing: 8
    hoverEnabled: true
    font.weight: Font.Medium
    popup.padding: 4
    popup.background: Rectangle {
        radius: 8
        color: combo.theme.panel
        border.color: combo.theme.line
    }
    delegate: AppItemDelegate {
        required property int index
        theme: combo.theme
        width: ListView.view.width
        text: combo.textAt(index)
        highlighted: combo.highlightedIndex === index
        font.weight: combo.currentIndex === index ? Font.DemiBold : Font.Normal
    }
    indicator: Label {
        readonly property string family: ApplicationWindow.window?.menuBar?.symbolFont ?? ""
        x: combo.mirrored ? combo.padding : combo.width - width - combo.padding
        y: (combo.height - height) / 2
        text: family ? "expand_more" : "▾"
        font.family: family || Qt.application.font.family
        font.pixelSize: 18
        color: combo.theme.secondaryText
    }
    background: Rectangle {
        implicitWidth: 110
        implicitHeight: 38
        radius: 8
        color: combo.theme.surface
        border.color: combo.visualFocus || combo.hovered || combo.down ? combo.theme.accent : combo.theme.line
    }
}
