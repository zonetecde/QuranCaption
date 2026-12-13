import QtQuick
import QtQuick.Controls

ItemDelegate {
    id: delegate
    required property AppTheme theme
    palette.highlightedText: theme.text
    background: Rectangle {
        implicitHeight: 36
        radius: 6
        color: delegate.highlighted || delegate.hovered ? delegate.theme.surface : "transparent"
        border.width: delegate.visualFocus ? 1 : 0
        border.color: delegate.theme.accent
    }
}
