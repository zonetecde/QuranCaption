pragma ComponentBehavior: Bound
import QtQuick
import QtQuick.Controls
import QtTest
import "../../qml" as App
import "../../qml/components"
import "../../qml/subtitles"

Item {
    id: suite
    width: 900
    height: 700

    AppTheme { id: themeStub }

    QuranWordPicker {
        id: picker
        visible: false
        theme: themeStub
        store: ({})
    }

    SubtitleTranslationDialog {
        id: translationDialog
        theme: themeStub
        store: storeStub
    }
    QtObject {
        id: storeStub
        property var currentProject: ({})
        property var projects: []
        property string errorMessage
        property bool canUndo: false
        property bool canRedo: false
        /** Rejects project creation so the window can report the failure. */
        function createProject(title, workflow, frame, status) {
            errorMessage = qsTrId("project.error.save")
            return false
        }
        /** Emits an operation failure from the project service. */
        function reportFailure(message) {
            if (errorMessage === message)
                errorMessageChanged()
            else
                errorMessage = message
        }
    }
    QtObject {
        id: previewStub
        property string errorMessage
        property real positionUs
        property real durationUs
        property bool playing
        /** Accepts the monitor sink without creating a decoder. */
        function setVideoSink(sink) {}
    }
    QtObject {
        id: exportStub
        property bool available: true
        property bool running: false
        property string errorMessage
        property string output
        signal stateChanged()
    }
    App.Main {
        id: window
        store: storeStub
        preview: previewStub
        videoExport: exportStub
        width: 900
        height: 700
    }
    TestCase {
        name: "ApplicationErrorToast"
        when: windowShown

        /** Verifies that an invalid subtitle placement raises the shared toast. */
        function test_localSubtitleValidation() {
            const missing = findChild(picker, "quranUnavailableToast")
            verify(!missing.visible)
            picker.visible = true
            tryVerify(() => missing.opened)
            compare(missing.message, qsTrId("editor.subtitle.unavailable"))
            picker.visible = false
            tryVerify(() => !missing.visible)

            translationDialog.openFor({ translations: [{ kind: "freeText", language: "en", text: "Translation" }] })
            tryVerify(() => translationDialog.opened)
            const choice = findChild(translationDialog, "subtitleTranslationChoice")
            choice.currentIndex = 1
            choice.activated(1)
            const language = findChild(translationDialog, "subtitleTranslationLanguage")
            language.text = "en"
            const duplicate = findChild(translationDialog, "duplicateTranslationToast")
            tryVerify(() => duplicate.opened)
            compare(duplicate.message, qsTrId("editor.subtitle.translationExists"))
            verify(!findChild(translationDialog, "saveSubtitleTranslationButton").enabled)
            language.text = "fr"
            tryVerify(() => !duplicate.visible)
            translationDialog.close()
        }

        /** Verifies that project and export failures appear in the shared toast. */
        function test_modelAndExportErrors() {
            const toast = findChild(window, "applicationErrorToast")
            verify(toast !== null, "Missing shared application error toast")
            toast.duration = 100
            storeStub.reportFailure(qsTrId("editor.timeline.error"))
            tryVerify(() => toast.opened)
            compare(toast.message, qsTrId("editor.timeline.error"))
            tryVerify(() => !toast.visible)
            storeStub.reportFailure(qsTrId("editor.timeline.error"))
            tryVerify(() => toast.opened)
            tryVerify(() => !toast.visible)
            storeStub.errorMessage = ""
            verify(!toast.visible)

            window.beginProject()
            const create = findChild(window, "projectCreationDialog")
            tryVerify(() => create.opened)
            const title = findChild(create, "projectTitleInput")
            verify(title !== null)
            title.text = "Draft"
            findChild(create, "createProjectButton").clicked()
            tryVerify(() => toast.opened)
            compare(toast.message, qsTrId("project.error.save"))
            verify(create.opened)
            verify(toast.z > create.z)
            tryVerify(() => !toast.visible)
            create.close()

            const exportDialog = findChild(window, "videoExportDialog")
            exportDialog.open()
            tryVerify(() => exportDialog.opened)
            exportStub.errorMessage = qsTrId("editor.export.destinationError")
            exportStub.stateChanged()
            tryVerify(() => toast.opened)
            compare(toast.message, exportStub.errorMessage)
            verify(exportDialog.opened)
            tryVerify(() => !toast.visible)
            exportStub.stateChanged()
            tryVerify(() => toast.opened)
            exportDialog.close()

            previewStub.errorMessage = qsTrId("editor.monitor.error")
            compare(toast.message, previewStub.errorMessage)
            tryVerify(() => !toast.visible)
        }
    }
}
