import QtQuick
import QtQuick.Controls
import QtQuick.Layouts

Rectangle {
    required property var theme

    color: theme.panel
    border.color: theme.line
    clip: true

    component Heading: RowLayout {
        id: heading
        required property string title
        required property string symbol
        Layout.alignment: Qt.AlignHCenter
        spacing: 8
        Label {
            readonly property string family: ApplicationWindow.window?.menuBar?.symbolFont ?? ""
            visible: Boolean(family)
            text: heading.symbol
            font.family: family
            font.pixelSize: 24
            color: palette.highlight
            Accessible.ignored: true
        }
        Label {
            text: heading.title
            font.pixelSize: 20
            font.weight: Font.DemiBold
        }
    }
}
