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
    implicitHeight: Math.max(58, details.implicitHeight + 20)
    implicitWidth: 140
    radius: 12
    border.width: option.visualFocus ? 2 : 1
    border.color: checked || option.visualFocus ? theme.accent : theme.line
    color: checked || option.hovered ? theme.surface : theme.panel
    opacity: enabled ? 1 : 0.5

    RadioButton {
        id: option
        anchors.left: parent.left
        anchors.right: info.left
        anchors.top: parent.top
        anchors.bottom: parent.bottom
        leftPadding: 16
        indicator: Item {}
        contentItem: Item {
            Column {
                id: details
                width: parent.width
                anchors.verticalCenter: parent.verticalCenter
                spacing: 4
                Label {
                    width: parent.width
                    text: option.text
                    color: choice.theme.text
                    font.pixelSize: 14
                    font.weight: Font.Medium
                    wrapMode: Text.Wrap
                }
                Label {
                    width: parent.width
                    text: choice.engine
                    color: choice.theme.muted
                    font.pixelSize: 12
                    wrapMode: Text.Wrap
                }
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
