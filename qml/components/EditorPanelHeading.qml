import QtQuick
import QtQuick.Controls
import QtQuick.Layouts

Label {
    required property var theme

    Layout.fillWidth: true
    Layout.leftMargin: 12
    Layout.rightMargin: 12
    Layout.preferredHeight: 38
    verticalAlignment: Text.AlignVCenter
    color: theme.text
    font.pixelSize: theme.sectionSize
    font.weight: Font.DemiBold
    elide: Text.ElideRight
}
