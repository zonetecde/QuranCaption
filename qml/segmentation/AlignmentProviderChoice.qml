pragma ComponentBehavior: Bound

import QtQuick
import QtQuick.Controls
import QtQuick.Layouts
import "../components"

Rectangle {
    id: choice
    required property ButtonGroup group
    required property string engine
    required property string label
    required property string notice
    required property string credit
    required property string infoName
    required property string symbolFont
    required property var theme
    property alias checked: option.checked
    Layout.fillWidth: true
    implicitHeight: 58
    implicitWidth: 140
    radius: 9
    border.color: checked ? theme.accent : theme.line
    color: checked ? Qt.tint(theme.panel, Qt.alpha(theme.accent, 0.1)) : theme.surface

    RadioButton {
        id: option
        anchors.left: parent.left
        anchors.right: info.left
        anchors.top: parent.top
        anchors.bottom: parent.bottom
        leftPadding: 14
        indicator: Item {}
        contentItem: Item {
            Column {
                anchors.verticalCenter: parent.verticalCenter
                spacing: 2
                Label { text: option.text; color: choice.checked ? choice.theme.accent : choice.theme.text; font.weight: Font.DemiBold }
                Label { text: choice.engine; color: choice.theme.secondaryText; font.pixelSize: 11 }
            }
        }
        text: choice.label
        ButtonGroup.group: choice.group
    }

    InfoButton {
        id: info
        anchors.right: parent.right
        anchors.rightMargin: 8
        anchors.verticalCenter: parent.verticalCenter
        width: 36
        height: 36
        objectName: choice.infoName
        theme: choice.theme
        symbolFont: choice.symbolFont
        Accessible.name: qsTrId("segmentation.info").arg(choice.label)
        infoText: choice.credit
    }
}
