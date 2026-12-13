pragma ComponentBehavior: Bound
import QtQuick
import QtQuick.Controls
import QtQuick.Layouts
import "../components"

ColumnLayout {
    id: panel
    required property var theme
    required property var job
    required property string symbolFont
    required property bool local
    readonly property var options: ({model: modelChoice.second ? "Large" : "Base",
        device: deviceChoice.second ? "CPU" : "GPU", startEarlierMs: early.value,
        endLaterMs: late.value, keepVisible: continuity.checked})
    readonly property int fieldSpacing: 6
    spacing: 20
    component Heading: Label {
        color: panel.theme.text
        font.pixelSize: panel.theme.sectionSize
        font.weight: Font.DemiBold
    }
    component Pair: RowLayout {
        id: pair
        required property string title
        required property string key
        required property var choices
        property bool second: false
        Layout.fillWidth: true
        spacing: 8
        Repeater {
            model: pair.choices
            AppButton {
                required property int index
                required property string modelData
                Layout.fillWidth: true
                Layout.preferredWidth: 1
                objectName: pair.key + "-" + index
                text: modelData
                checked: pair.second === (index === 1)
                Accessible.name: pair.title + " · " + text
                Accessible.role: Accessible.RadioButton
                background: Rectangle {
                    radius: 8
                    color: parent.checked || parent.hovered ? panel.theme.surface : panel.theme.panel
                    border.width: parent.visualFocus ? 2 : 1
                    border.color: parent.checked || parent.visualFocus ? panel.theme.accent : panel.theme.line
                }
                onClicked: pair.second = index === 1
            }
        }
    }
    component Offset: AppSpinBox {
        theme: panel.theme
        required property string caption
        Layout.fillWidth: true
        Layout.preferredWidth: 1
        from: 0
        to: 1000
        stepSize: 10
        editable: true
        Accessible.name: caption
    }
    component GapOption: RadioButton {
        id: option
        ButtonGroup.group: gaps
        indicator: Rectangle {
            x: option.leftPadding
            anchors.verticalCenter: parent.verticalCenter
            implicitWidth: 17; implicitHeight: 17; radius: 9
            color: option.checked ? panel.theme.accent : panel.theme.surface
            border.color: option.checked || option.visualFocus ? panel.theme.accent : panel.theme.muted
            Rectangle { anchors.centerIn: parent; width: 7; height: 7; radius: 4; visible: option.checked; color: panel.theme.accentText }
        }
    }
    ButtonGroup { id: gaps }
    AlignmentTokenEditor {
        visible: !panel.local
        Layout.fillWidth: true
        theme: panel.theme
        symbolFont: panel.symbolFont
        job: panel.job
    }
    GridLayout {
        visible: !panel.local
        Layout.fillWidth: true
        columns: 2
        columnSpacing: 12
        rowSpacing: panel.fieldSpacing
        Heading { text: qsTrId("segmentation.model") }
        Heading { text: qsTrId("segmentation.device") }
        Pair { id: modelChoice; key: "model"; title: qsTrId("segmentation.model"); choices: [qsTrId("segmentation.base"), qsTrId("segmentation.large")] }
        Pair { id: deviceChoice; key: "device"; title: qsTrId("segmentation.device"); choices: [qsTrId("segmentation.gpu"), qsTrId("segmentation.cpu")] }
    }
    ColumnLayout {
        Layout.fillWidth: true
        spacing: 12
        Heading { text: qsTrId("segmentation.boundaries") }
        GridLayout {
            Layout.fillWidth: true
            columns: 2
            columnSpacing: 12
            rowSpacing: panel.fieldSpacing
            Label { Layout.fillWidth: true; wrapMode: Text.Wrap; text: qsTrId("segmentation.earlier"); color: panel.theme.muted; font.pixelSize: 12 }
            Label { Layout.fillWidth: true; wrapMode: Text.Wrap; text: qsTrId("segmentation.later"); color: panel.theme.muted; font.pixelSize: 12 }
            Offset { id: early; objectName: "startEarlier"; value: 100; caption: qsTrId("segmentation.earlier") }
            Offset { id: late; objectName: "endLater"; value: 200; caption: qsTrId("segmentation.later") }
        }
        ColumnLayout {
            spacing: 0
            GapOption { text: qsTrId("segmentation.keepGaps"); checked: true }
            GapOption {
                id: continuity
                objectName: "keepVisible"
                Layout.fillWidth: true
                text: qsTrId("segmentation.hold")
            }
        }
    }
}
