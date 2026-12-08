pragma ComponentBehavior: Bound

import QtQuick
import QtQuick.Controls
import QtTest
import "../../qml/components"
import "../../qml/editor"

Item {
    id: suite
    width: 1100
    height: 720

    QtObject {
        id: playback
        property string errorMessage
        property real positionUs: 3000000
        property real durationUs: 15000000
        property bool playing: false
        /** Accepts the monitor sink without creating a decoder. */
        function setVideoSink(sink) {}
        /** Moves the mock playhead to a project timestamp. */
        function seek(timeUs) { positionUs = timeUs }
    }

    QtObject {
        id: storeStub
        property string errorMessage
        property int copied
        property int removed
        property int pasted
        property bool locked: false
        property var project: ({
            id: "p1", title: "Test", initialWorkflow: "recitation", assets: [],
            tracks: [{ id: "s", kind: "subtitle" }],
            clips: [{ id: "c", trackId: "s", inUs: 0, outUs: 8000000, content: {kind: "freeText", text: "cue"} }]
        })
        /** Uses the track ID as the visible mock label. */
        function trackName(id) { return id }
        /** Leaves link commands disabled for this subtitle fixture. */
        function clipLinkAction(ids) { return "" }
        /** Supplies the visible text of the selected subtitle. */
        function subtitleText(content) { return "cue" }
        /** Reports whether the test lane currently permits editing. */
        function canEditClips(ids) { return !locked }
        /** Records the copy and returns a project-local snapshot. */
        function copyClips(ids) {
            ++copied
            return { projectId: project.id, clips: ids }
        }
        /** Removes the fixture clip and records the cut. */
        function removeClips(ids) {
            ++removed
            project = Object.assign({}, project, { clips: [] })
            return true
        }
        /** Accepts clipboard contents at the current project playhead. */
        function pasteClips(snapshot, atUs) {
            ++pasted
            return snapshot.projectId === project.id && atUs === playback.positionUs ? ["c"] : []
        }
    }

    EditorView {
        id: editor
        anchors.fill: parent
        project: storeStub.project
        theme: AppTheme {}
        store: storeStub
        preview: playback
    }

    TextField { id: textEntry; text: "text" }

    TestCase {
        name: "TimelineClipboardShortcuts"
        when: windowShown

        /** Checks the clipboard in the timeline, its menu, and a focused text field. */
        function test_keyboardAndMenu() {
            const timeline = findChild(editor, "timeline")
            const clip = findChild(timeline, "moveClip-c")
            verify(waitForRendering(clip))
            mouseClick(clip, clip.width / 2, clip.height / 2, Qt.RightButton)
            const copy = findChild(timeline, "copyClipMenuItem")
            const cut = findChild(timeline, "cutClipMenuItem")
            const paste = findChild(timeline, "pasteClipMenuItem")
            verify(copy && cut && paste, "Missing timeline clipboard menu entries")
            tryVerify(() => copy.visible)
            verify(copy.enabled && cut.enabled && !paste.enabled)
            keyClick(Qt.Key_C, Qt.ControlModifier)
            compare(storeStub.copied, 1)
            mouseClick(clip, clip.width / 2, clip.height / 2, Qt.RightButton)
            tryVerify(() => paste.visible && paste.enabled)
            mouseClick(paste)
            compare(storeStub.pasted, 1)
            keyClick(Qt.Key_V, Qt.ControlModifier)
            compare(storeStub.pasted, 2)

            textEntry.forceActiveFocus()
            textEntry.selectAll()
            keyClick(Qt.Key_C, Qt.ControlModifier)
            keyClick(Qt.Key_V, Qt.ControlModifier)
            compare(storeStub.copied, 1)
            compare(storeStub.pasted, 2)
            verify(textEntry.activeFocus)

            timeline.forceActiveFocus()
            keyClick(Qt.Key_X, Qt.ControlModifier)
            compare(storeStub.copied, 2)
            compare(storeStub.removed, 1)
            keyClick(Qt.Key_V, Qt.ControlModifier)
            compare(storeStub.pasted, 3)
            storeStub.project = Object.assign({}, storeStub.project, { id: "p2" })
            keyClick(Qt.Key_V, Qt.ControlModifier)
            compare(storeStub.pasted, 3)
        }
    }
}
