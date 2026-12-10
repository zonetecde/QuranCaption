pragma ComponentBehavior: Bound
import QtQuick
import QtTest
import "../../qml/components"
import "../../qml/editor"

Item {
    width: 1100
    height: 760

    EditorView {
        id: editor
        anchors.fill: parent
        theme: AppTheme {}
        project: ({id: "segmentation-tabs-test", title: "Test", initialWorkflow: "recitation",
                   tracks: [{id: "s", kind: "subtitle"}], clips: []})
        preview: QtObject { property real positionUs: 0; property real durationUs: 0 }
        store: ({trackName: id => id, clipLinkAction: () => "", subtitleText: () => "",
            setSegmentationMode: mode => editor.project = Object.assign({}, editor.project, {segmentationMode: mode})})
        segmentation: QtObject {
            property string stage: "idle"
            property bool localAvailable: true
            property int conflictCount: 0
            property var preview: []
            property bool canApply: false
            signal changed()
            /** @returns {boolean} Whether the simulated project accepted the reviewed result. */
            function apply() {
                if (canApply) editor.store.setSegmentationMode("manual")
                return canApply
            }
            /** Discards the pending review. @returns {void} */
            function cancel() { stage = "idle" }
        }
    }

    TestCase {
        name: "SubtitleModes"
        when: windowShown
        /** Exercises defaults, explicit choices, project switching and acceptance of a review. @returns {void} */
        function test_navigationAndApply() {
            const empty = editor.project
            const existing = Object.assign({}, empty, {id: "segmentation-tabs-existing",
                clips: [{id: "caption", trackId: "s", inUs: 0, outUs: 1000000, content: {kind: "freeText", text: "A"}}]})
            mouseClick(findChild(editor, "subtitlesEditorTab"))
            const ai = findChild(editor, "aiSegmentationTab")
            const manual = findChild(editor, "manualSegmentationTab")
            const next = findChild(editor, "segmentationNext")
            tryVerify(() => ai.checked && next.visible)
            verify(!findChild(editor, "saveSubtitleButton").visible)
            editor.project = existing
            tryVerify(() => ai.checked && next.visible)
            editor.project = empty
            mouseClick(manual)
            tryVerify(() => manual.checked && findChild(editor, "saveSubtitleButton").visible)
            mouseClick(findChild(editor, "videoEditorTab"))
            mouseClick(findChild(editor, "subtitlesEditorTab"))
            verify(manual.checked)
            verify(editor.manualSegmentation)
            editor.project = existing
            waitForRendering(ai)
            tryVerify(() => !editor.manualSegmentation && ai.checked && next.visible)
            waitForRendering(next)
            mouseClick(next)
            tryVerify(() => !next.visible)
            tryVerify(() => findChild(editor, "alignmentSubmit") !== null)
            const submit = findChild(editor, "alignmentSubmit")
            tryVerify(() => submit?.visible && findChild(editor, "model-1").visible)
            editor.segmentation.stage = "review"
            mouseClick(submit)
            verify(ai.checked && submit.visible)
            editor.segmentation.canApply = true
            mouseClick(submit)
            tryVerify(() => manual.checked && !next.visible)
            compare(editor.project.segmentationMode, "manual")
            verify(editor.reading.options.segmentationMode === undefined)
        }
    }
}
