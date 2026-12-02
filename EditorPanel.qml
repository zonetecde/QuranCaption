import QtQuick

Rectangle {
    required property var theme

    color: theme.panel
    border.color: theme.line
    radius: 5
    clip: true
}
