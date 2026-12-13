pragma ComponentBehavior: Bound
import QtQuick
import QtQuick.Controls
import QtQuick.Layouts
import "../components"

ColumnLayout {
    id: options
    required property var theme
    required property int verseCount
    required property var recording
    required property bool allowTiming
    property alias first: firstVerse.value
    property alias last: lastVerse.value
    readonly property bool withTiming: allowTiming && recording.timed === true && timed.checked
    readonly property var timing: ({timed: withTiming, flac: lossless.checked,
        startEarlierMs: early.value, endLaterMs: late.value, keepVisible: hold.checked})
    visible: recording.flac === true || (allowTiming && recording.timed === true)
    spacing: 8

    component NumberField: AppSpinBox {
        required property string caption
        Layout.fillWidth: true
        Layout.preferredWidth: 1
        theme: options.theme
        editable: true
        Accessible.name: caption
    }
    AppCheckBox {
        id: lossless
        visible: options.recording.flac === true
        enabled: options.recording.m4a === true
        onEnabledChanged: checked = !enabled
        text: qsTrId("recitations.lossless")
    }
    AppCheckBox {
        id: timed
        objectName: "includeRecitationSubtitles"
        visible: options.allowTiming && options.recording.timed === true
        checked: true
        text: qsTrId("recitations.timed")
    }
    GridLayout {
        visible: options.withTiming
        Layout.fillWidth: true
        columns: 2
        Label { text: qsTrId("recitations.from"); color: options.theme.secondaryText }
        Label { text: qsTrId("recitations.to"); color: options.theme.secondaryText }
        NumberField {
            id: firstVerse
            caption: qsTrId("recitations.from")
            from: 1; to: options.verseCount
            onValueModified: if (value > lastVerse.value) lastVerse.value = value
        }
        NumberField {
            id: lastVerse
            caption: qsTrId("recitations.to")
            from: firstVerse.value; to: options.verseCount
        }
    }
    AppButton {
        visible: options.withTiming
        text: qsTrId("segmentation.boundaries")
        checkable: true
        flat: !checked
        id: boundaries
    }
    GridLayout {
        visible: options.withTiming && boundaries.checked
        Layout.fillWidth: true
        columns: 2
        Label { text: qsTrId("segmentation.earlier"); color: options.theme.secondaryText }
        Label { text: qsTrId("segmentation.later"); color: options.theme.secondaryText }
        NumberField { id: early; caption: qsTrId("segmentation.earlier"); to: 1000; value: 100; stepSize: 10 }
        NumberField { id: late; caption: qsTrId("segmentation.later"); to: 1000; value: 200; stepSize: 10 }
        AppCheckBox { id: hold; Layout.columnSpan: 2; text: qsTrId("segmentation.hold") }
    }
}
