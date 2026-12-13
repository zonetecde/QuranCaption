pragma ComponentBehavior: Bound
import QtQuick
import QtQuick.Controls
import QtQuick.Layouts
import "../components"

ColumnLayout {
    id: range
    required property var theme
    required property string symbolFont
    required property bool audio
    readonly property string start: startField.text.trim()
    readonly property string end: endField.text.trim()
    readonly property bool hasRange: start !== "" || end !== ""
    readonly property bool precise: hasRange && !audio && exact.checked
    spacing: 6

    AppButton {
        id: disclosure
        objectName: "linkAdvanced"
        Layout.fillWidth: true
        checkable: true
        horizontalPadding: 12
        verticalPadding: 10
        text: !checked && range.hasRange ? qsTrId("media.link.advancedWithRange") : qsTrId("media.link.advanced")
        contentItem: RowLayout {
            Label {
                Layout.fillWidth: true
                text: disclosure.text
                font.pixelSize: 12
                color: range.theme.secondaryText
                wrapMode: Text.Wrap
            }
            Label {
                font.family: range.symbolFont
                font.pixelSize: 18
                text: range.symbolFont ? (disclosure.checked ? "expand_less" : "expand_more")
                                       : (disclosure.checked ? "▴" : "▾")
                color: range.theme.secondaryText
                Accessible.ignored: true
            }
        }
    }
    Label {
        Layout.fillWidth: true
        visible: disclosure.checked
        text: qsTrId("media.link.range")
        color: range.theme.muted
        font.pixelSize: 12
        wrapMode: Text.Wrap
    }
    GridLayout {
        visible: disclosure.checked
        Layout.fillWidth: true
        columns: 2
        rowSpacing: 4
        columnSpacing: 8
        Label { text: qsTrId("media.link.start"); color: range.theme.text }
        Label { text: qsTrId("media.link.end"); color: range.theme.text }
        AppTextField {
            id: startField
            objectName: "linkStart"
            Layout.fillWidth: true
            Layout.preferredWidth: 1
            selectByMouse: true
            Accessible.name: qsTrId("media.link.start")
        }
        AppTextField {
            id: endField
            objectName: "linkEnd"
            Layout.fillWidth: true
            Layout.preferredWidth: 1
            selectByMouse: true
            Accessible.name: qsTrId("media.link.end")
        }
    }
    AppCheckBox {
        id: exact
        objectName: "linkPrecise"
        visible: disclosure.checked && !range.audio && range.hasRange
        text: qsTrId("media.link.precise")
    }
}
