pragma ComponentBehavior: Bound

import QtQuick
import QtTest
import "../../qml/components"
import "../../qml/timeline"

Item {
    width: 900
    height: 360

    QtObject {
        id: playback
        property real positionUs: 0
        property real durationUs: 10000000
    }

    QtObject {
        id: storeStub
        readonly property var initialTracks: [{ id: "v1", kind: "video" }, { id: "v2", kind: "video" }]
        property var tracks: initialTracks
        property var rename: []
        property var output: []

        /** Returns the fixture label for a track. */
        function trackName(id) { return id }
        /** Records the rename accepted by the inline editor. */
        function renameTrack(id, label) {
            rename = [id, label]
            return true
        }
        /** Records the output change and refreshes the header delegates. */
        function setTrackOutputEnabled(id, enabled) {
            output = [...output, [id, enabled]]
            tracks = tracks.map(track => track.id === id ? Object.assign({}, track, { outputEnabled: enabled }) : track)
            return true
        }
    }

    TimelineView {
        id: timeline
        anchors.fill: parent
        store: storeStub
        preview: playback
        project: ({ id: "p", tracks: storeStub.tracks })
        assets: []
        compact: false
        canvas: ({ fpsNum: 30, fpsDen: 1 })
        linkSequence: "U"
        deleteSequence: "Delete"
        backspaceSequence: "Backspace"
        linkShortcutText: "U"
        deleteShortcutText: "Delete"
        theme: AppTheme {}
    }

    TestCase {
        name: "TrackRenameVisibility"
        when: windowShown

        /** Restores the track data before each shortcut check. */
        function init() {
            timeline.timeline.selection.clear()
            storeStub.tracks = storeStub.initialTracks
            storeStub.rename = []
            storeStub.output = []
        }

        /** Opens the inline editor with F2 and lets H reach the text field. */
        function test_renameSelectedTrack() {
            mouseClick(findChild(timeline, "timelineTrack-v1"), 12, 12)
            const name = findChild(timeline, "timelineTrackName-v1")
            keyClick(Qt.Key_F2)
            tryVerify(() => name.activeFocus, 1000)
            compare(name.selectedText, "v1")
            keyClick(Qt.Key_H)
            compare(name.text, "h")
            compare(storeStub.output, [])
            keyClick(Qt.Key_Return)
            tryCompare(storeStub, "rename", ["v1", "h"])
        }

        /** Toggles the selected track twice, including after the model changes. */
        function test_toggleSelectedTrack() {
            mouseClick(findChild(timeline, "timelineTrack-v1"), 12, 12)
            keyClick(Qt.Key_H)
            tryCompare(storeStub, "output", [["v1", false]], 1000)
            keyClick(Qt.Key_H)
            tryCompare(storeStub, "output", [["v1", false], ["v1", true]], 1000)
        }

        /** Runs the advertised shortcuts on the right-clicked track. */
        function test_contextMenuTrack() {
            mouseClick(findChild(timeline, "timelineTrack-v1"), 12, 12)
            mouseClick(findChild(timeline, "timelineTrack-v2"), 12, 12, Qt.RightButton)
            const option = findChild(timeline, "trackOutputMenuItem")
            tryVerify(() => option.visible)
            compare(option.shortcutText, "H")
            keyClick(Qt.Key_H)
            tryCompare(storeStub, "output", [["v2", false]], 1000)
            tryVerify(() => !timeline.contextMenuOpen)
            mouseClick(findChild(timeline, "timelineTrack-v2"), 12, 12, Qt.RightButton)
            tryVerify(() => option.visible)
            keyClick(Qt.Key_F2)
            tryVerify(() => findChild(timeline, "timelineTrackName-v2").activeFocus, 1000)
            keyClick(Qt.Key_Escape)
        }
    }
}
