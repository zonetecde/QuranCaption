pragma ComponentBehavior: Bound
import QtQuick
import QtQuick.Controls
import QtQuick.Layouts

RowLayout {
    id: bar
    required property var theme
    required property string title
    required property string symbolFont
    property string symbol: "auto_awesome"
    required property real inset
    spacing: 10
    Rectangle {
        Layout.leftMargin: bar.inset
        Layout.topMargin: 14
        implicitWidth: 36; implicitHeight: 36; radius: 18
        color: Qt.tint(bar.theme.panel, Qt.alpha(bar.theme.accent, 0.18))
        Label { anchors.centerIn: parent; text: bar.symbolFont ? bar.symbol : "✦"; font.family: bar.symbolFont; color: bar.theme.accent }
    }
    Label {
        Layout.topMargin: 14
        Layout.fillWidth: true
        text: bar.title
        color: bar.theme.text
        font.pixelSize: bar.theme.headingSize
        font.weight: Font.DemiBold
    }
}
