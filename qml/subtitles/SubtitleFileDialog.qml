pragma ComponentBehavior: Bound

import QtQuick
import QtQuick.Dialogs

Item {
    id: dialog

    required property var writer
    required property var project
    readonly property bool available: Boolean(writer?.available(project))
    readonly property bool chaptersAvailable: typeof writer?.saveChapters === "function"
        && Boolean(project.markers?.length)
    readonly property bool opened: destination.visible || source.visible || failure.visible

    signal imported(var cues)

    /**
     * Opens the native destination picker for a fixed copy of this project.
     * @param {boolean} webVtt Whether the file should use WebVTT format.
     * @returns {void}
     */
    function openFor(webVtt) {
        openExport(webVtt ? "vtt" : "srt")
    }

    /**
     * Opens the picker for one of the timed-text outputs.
     * @param {string} format The SRT, WebVTT or chapter format.
     */
    function openExport(format) {
        if (destination.format !== format)
            destination.selectedFile = ""
        destination.format = format
        destination.snapshot = project
        destination.open()
    }

    /**
     * Opens the native SRT picker for the active project.
     * @returns {void}
     */
    function openImport() {
        source.projectId = project.id
        source.open()
    }

    /**
     * Presents a timed-text read or write failure.
     * @param {string} title The action that failed.
     * @param {string} message The translated diagnostic.
     * @returns {void}
     */
    function showError(title, message) {
        failure.title = title
        failure.text = message
        failure.open()
    }

    FileDialog {
        id: source
        objectName: "subtitleImportSource"
        property string projectId

        title: qsTrId("editor.subtitle.importSrt")
        fileMode: FileDialog.OpenFile
        nameFilters: [qsTrId("editor.export.srtFilter")]
        onAccepted: {
            if (dialog.project.id !== projectId)
                return
            const result = dialog.writer.readSrt(selectedFile)
            if (result.error)
                dialog.showError(title, result.error)
            else
                dialog.imported(result.cues)
        }
    }

    FileDialog {
        id: destination
        objectName: "subtitleExportDestination"
        property string format: "srt"
        readonly property bool webVtt: format === "vtt"
        readonly property bool chapters: format === "chapters"
        property var snapshot: null

        title: chapters ? qsTrId("editor.export.chapterDestination") : qsTrId("editor.export.subtitleDestination")
        fileMode: FileDialog.SaveFile
        nameFilters: [chapters ? qsTrId("editor.export.chapterFilter")
            : webVtt ? qsTrId("editor.export.vttFilter") : qsTrId("editor.export.srtFilter")]
        defaultSuffix: chapters ? "txt" : format
        onAccepted: {
            const error = chapters ? dialog.writer.saveChapters(snapshot, selectedFile)
                : dialog.writer.save(snapshot, selectedFile, webVtt)
            snapshot = null
            if (error)
                dialog.showError(title, error)
        }
        onRejected: snapshot = null
    }

    MessageDialog {
        id: failure
        buttons: MessageDialog.Ok
    }
}
