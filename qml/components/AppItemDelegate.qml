import QtQuick.Controls

ItemDelegate {
    // Basic paints selected list rows with palette.light rather than the text selection background.
    required property AppTheme theme
    palette.highlightedText: theme.text
}
