pragma ComponentBehavior: Bound

import QtQuick
import QtQuick.Controls

Button {
    required property var theme

    highlighted: enabled
    palette.dark: theme.accent
    palette.brightText: theme.accentText
    palette.buttonText: theme.muted
}
