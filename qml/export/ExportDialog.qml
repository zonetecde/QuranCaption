pragma ComponentBehavior: Bound

import QtQuick
import QtQuick.Controls
import QtQuick.Dialogs
import QtQuick.Layouts

Dialog {
    id: dialog
    objectName: "videoExportDialog"

    required property var exporter
    required property var theme
    property var markedRange: null
    readonly property var selectedRange: rangeChoice.visible && rangeChoice.checked ? markedRange : null
    readonly property bool running: Boolean(exporter?.running)
    readonly property bool prepareBeforeDestination: Qt.platform.os === "android"
    readonly property bool candidateReady: Boolean(exporter?.retryAvailable)
        && (typeof exporter.isPreparedRange === "function"
            ? exporter.isPreparedRange(selectedRange?.inUs ?? -1, selectedRange?.outUs ?? -1) : !selectedRange)
    readonly property bool needsPreparation: prepareBeforeDestination && !candidateReady
    property bool openFailed: false

    anchors.centerIn: parent
    width: Math.min(420, parent.width - 24)
    title: qsTrId("editor.export.video")
    modal: true
    closePolicy: running ? Popup.NoAutoClose : Popup.CloseOnEscape | Popup.CloseOnPressOutside
    onOpened: {
        openFailed = false
        rangeChoice.checked = false
    }

    FileDialog {
        id: destination
        objectName: "videoExportDestination"
        title: qsTrId("editor.export.destination")
        fileMode: FileDialog.SaveFile
        nameFilters: [qsTrId("editor.export.filter")]
        defaultSuffix: "mp4"
        onAccepted: {
            const range = dialog.selectedRange
            if (range)
                dialog.exporter.startRange(selectedFile, range.inUs, range.outUs)
            else
                dialog.exporter.start(selectedFile)
        }
    }

    contentItem: ColumnLayout {
        spacing: 10

        CheckBox {
            id: rangeChoice
            objectName: "exportMarkedRangeCheckBox"
            visible: Boolean(dialog.markedRange) && typeof dialog.exporter?.startRange === "function"
            enabled: !dialog.running
            text: qsTrId("editor.export.markedRange")
        }

        Label {
            Layout.fillWidth: true
            visible: !dialog.running && ((!dialog.exporter?.available && !dialog.selectedRange) || Boolean(dialog.exporter?.errorMessage)
                || Boolean(String(dialog.exporter?.output || "")))
            text: dialog.exporter?.errorMessage || (String(dialog.exporter?.output || "")
                ? qsTrId("editor.export.success") : qsTrId("editor.export.profile"))
            color: dialog.exporter?.errorMessage ? dialog.theme.error : dialog.theme.text
            wrapMode: Text.Wrap
        }

        Label {
            Layout.fillWidth: true
            visible: dialog.running
            text: dialog.exporter?.publishing ? qsTrId("editor.export.publishing") : qsTrId("editor.export.encoding")
            color: dialog.theme.text
        }

        ProgressBar {
            Layout.fillWidth: true
            visible: dialog.running
            value: dialog.exporter?.progress || 0
            indeterminate: Boolean(dialog.exporter?.publishing) || value >= 0.99
        }

        Label {
            Layout.fillWidth: true
            visible: dialog.openFailed
            text: qsTrId("editor.export.openError")
            color: dialog.theme.error
            wrapMode: Text.Wrap
        }

        Flow {
            Layout.fillWidth: true
            spacing: 6

            Button {
                objectName: "chooseExportDestinationButton"
                visible: !dialog.running && Boolean(dialog.exporter?.available || dialog.selectedRange)
                text: dialog.needsPreparation ? qsTrId("editor.export.prepare")
                    : dialog.candidateReady && dialog.exporter?.errorMessage
                        ? qsTrId("editor.export.retry") : qsTrId("editor.export.chooseDestination")
                onClicked: {
                    dialog.openFailed = false
                    if (!dialog.needsPreparation) {
                        destination.open()
                        return
                    }
                    const range = dialog.selectedRange
                    if (range)
                        dialog.exporter.prepareRange(range.inUs, range.outUs)
                    else
                        dialog.exporter.prepare()
                }
            }
            Button {
                objectName: "openExportButton"
                visible: !dialog.running && Boolean(String(dialog.exporter?.output || ""))
                text: qsTrId("editor.export.open")
                onClicked: dialog.openFailed = !Qt.openUrlExternally(dialog.exporter.output)
            }
            Button {
                enabled: !dialog.running || Boolean(dialog.exporter?.cancelAvailable)
                text: dialog.running ? qsTrId("common.cancel") : qsTrId("editor.export.close")
                onClicked: {
                    if (dialog.running)
                        dialog.exporter.cancel()
                    else
                        dialog.close()
                }
            }
        }
    }
}
