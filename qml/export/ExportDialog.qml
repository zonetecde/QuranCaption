pragma ComponentBehavior: Bound

import QtQuick
import "../components"
import QtQuick.Controls
import QtQuick.Dialogs
import QtQuick.Layouts

AppDialog {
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
    signal errorRequested(string message)

    anchors.centerIn: parent
    width: Math.min(420, parent.width - 24)
    title: qsTrId("editor.export.video")
    modal: true
    padding: 16
    closePolicy: running ? Popup.NoAutoClose : Popup.CloseOnEscape | Popup.CloseOnPressOutside
    onOpened: rangeChoice.checked = false

    Connections {
        target: dialog.exporter

        /** Forwards a finished export error to the application toast. */
        function onStateChanged() {
            if (!dialog.running && dialog.exporter?.errorMessage)
                dialog.errorRequested(dialog.exporter.errorMessage)
        }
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
        spacing: 12

        AppCheckBox {
            id: rangeChoice
            objectName: "exportMarkedRangeCheckBox"
            visible: Boolean(dialog.markedRange) && typeof dialog.exporter?.startRange === "function"
            enabled: !dialog.running
            text: qsTrId("editor.export.markedRange")
        }

        Label {
            Layout.fillWidth: true
            visible: !dialog.running && ((!dialog.exporter?.available && !dialog.selectedRange)
                || Boolean(String(dialog.exporter?.output || "")))
            text: String(dialog.exporter?.output || "") ? qsTrId("editor.export.success") : qsTrId("editor.export.profile")
            color: String(dialog.exporter?.output || "") ? dialog.theme.success : dialog.theme.secondaryText
            wrapMode: Text.Wrap
        }

        Label {
            Layout.fillWidth: true
            visible: dialog.running
            text: dialog.exporter?.publishing ? qsTrId("editor.export.publishing") : qsTrId("editor.export.encoding")
            color: dialog.theme.text
        }

        AppProgressBar {
            Layout.fillWidth: true
            visible: dialog.running
            value: dialog.exporter?.progress || 0
            indeterminate: Boolean(dialog.exporter?.publishing) || value >= 0.99
        }

        Flow {
            Layout.fillWidth: true
            spacing: 8

            AppButton {
                objectName: "chooseExportDestinationButton"
                highlighted: true
                visible: !dialog.running && Boolean(dialog.exporter?.available || dialog.selectedRange)
                text: dialog.needsPreparation ? qsTrId("editor.export.prepare")
                    : dialog.candidateReady && dialog.exporter?.errorMessage
                        ? qsTrId("editor.export.retry") : qsTrId("editor.export.chooseDestination")
                onClicked: {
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
            AppButton {
                objectName: "openExportButton"
                visible: !dialog.running && Boolean(String(dialog.exporter?.output || ""))
                text: qsTrId("editor.export.open")
                onClicked: {
                    if (!Qt.openUrlExternally(dialog.exporter.output))
                        dialog.errorRequested(qsTrId("editor.export.openError"))
                }
            }
            AppButton {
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
