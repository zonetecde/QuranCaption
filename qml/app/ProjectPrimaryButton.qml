pragma ComponentBehavior: Bound

import QtQuick
import QtQuick.Controls

import "../components"

AppButton {
    id: button
    required property var theme
    property string symbol

    highlighted: enabled
    palette.highlight: theme.accent
    palette.highlightedText: theme.accentText
    palette.dark: theme.accent
    palette.brightText: theme.accentText
    palette.buttonText: theme.muted
    leftPadding: horizontalPadding + (glyph.visible ? 28 : 0)
    Label {
        id: glyph
        visible: button.symbol !== "" && Boolean(ApplicationWindow.window?.menuBar?.symbolFont)
        anchors.left: parent.left
        anchors.leftMargin: button.horizontalPadding
        anchors.verticalCenter: parent.verticalCenter
        text: button.symbol
        font.family: ApplicationWindow.window?.menuBar?.symbolFont ?? ""
        font.pixelSize: 20
        color: button.highlighted ? button.theme.accentText : button.theme.muted
        Accessible.ignored: true
    }
}
