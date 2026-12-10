pragma ComponentBehavior: Bound

import QtQuick
import QtQuick.Controls

import "../components"

AppButton {
    required property var theme

    highlighted: enabled
    palette.highlight: theme.accent
    palette.highlightedText: theme.accentText
    palette.dark: theme.accent
    palette.brightText: theme.accentText
    palette.buttonText: theme.muted
}
