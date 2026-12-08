pragma ComponentBehavior: Bound

import QtQuick
import QtQuick.Controls

ComboBox {
    required property var theme

    // Basic highlights the popup row on a dark surface. Keep its label light.
    palette.highlightedText: theme.text
}
