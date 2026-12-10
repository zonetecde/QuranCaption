pragma ComponentBehavior: Bound

import QtQuick
import QtTest
import "../../qml/components"
import "../../qml/timeline"

Item {
    id: fixture
    width: 900
    height: 480

    QtObject {
        id: playback
        property real positionUs: 3000000
        property real durationUs: 14000000
    }

    QtObject {
        id: storeStub
        readonly property var initialTracks: [{ id: "v1", kind: "video" }, { id: "v2", kind: "video" },
            { id: "a1", kind: "audio" }]
        readonly property var initialClips: [
            { id: "one", trackId: "v1", assetId: "a", inUs: 1000000, outUs: 5000000 },
            { id: "two", trackId: "v1", assetId: "b", inUs: 6000000, outUs: 10000000 },
            { id: "other", trackId: "a1", assetId: "a", inUs: 1000000, outUs: 5000000 }]
        property var tracks: initialTracks
        property var clips: initialClips
        property var moves: []
        property var removed: []

        /** Returns the fixture label for a track. */
        function trackName(id) { return id }
        /** Disables link shortcuts for the fixture. */
        function clipLinkAction(ids) { return "" }
        /** Swaps neighboring video tracks in manifest order and records the command. */
        function moveTrack(id, direction) {
            moves = [...moves, [id, direction]]
            const index = tracks.findIndex(track => track.id === id)
            const next = index - direction
            const updated = [...tracks]
            updated[index] = tracks[next]
            updated[next] = tracks[index]
            tracks = updated
            return true
        }
        /** Removes only the requested track and its own clips. */
        function removeTrack(id) {
            removed = [...removed, id]
            tracks = tracks.filter(track => track.id !== id)
            clips = clips.filter(clip => clip.trackId !== id)
            return true
        }
        /** Applies the track output flag through the same fixture command for both controls. */
        function setTrackOutputEnabled(id, outputEnabled) {
            tracks = tracks.map(track => track.id === id ? Object.assign({}, track, { outputEnabled }) : track)
            return true
        }
    }

    TimelineView {
        id: timeline
        anchors.fill: parent
        store: storeStub
        preview: playback
        project: ({ id: "p", tracks: storeStub.tracks, clips: storeStub.clips })
        assets: []
        compact: false
        canvas: ({ fpsNum: 30, fpsDen: 1 })
        linkSequence: "Ctrl+L"
        deleteSequence: "Delete"
        backspaceSequence: "Backspace"
        linkShortcutText: "Ctrl+L"
        deleteShortcutText: "Delete"
        theme: AppTheme {}
    }

    TestCase {
        name: "TrackSelection"
        when: windowShown

        /** Resets the fixture before each test method. */
        function init() {
            timeline.timeline.selection.clear()
            storeStub.tracks = storeStub.initialTracks
            storeStub.clips = storeStub.initialClips
            storeStub.moves = []
            storeStub.removed = []
        }

        /** Checks the full lane, its clips and the keyboard track commands. */
        function test_selectMoveAndDeleteTrack() {
            const header = findChild(timeline, "timelineTrack-v1")
            verify(header)
            mouseClick(header, 12, 12)
            const lane = findChild(timeline, "timelineLane-v1")
            tryVerify(() => lane?.selected && header.selected)
            verify(lane.width > header.width)
            verify(findChild(timeline, "timelineClip-one").selected)
            verify(findChild(timeline, "timelineClip-two").selected)
            verify(!findChild(timeline, "timelineClip-other").selected)
            keyClick(Qt.Key_Up)
            tryCompare(storeStub, "moves", [["v1", -1]])
            tryVerify(() => findChild(timeline, "timelineLane-v1").selected)
            compare(timeline.visualLanes[1].id, "v1")
            keyClick(Qt.Key_Down)
            tryCompare(storeStub, "moves", [["v1", -1], ["v1", 1]])
            compare(timeline.visualLanes[2].id, "v1")
            fixture.forceActiveFocus()
            tryVerify(() => fixture.activeFocus && !timeline.activeFocus)
            keyClick(Qt.Key_Delete)
            tryCompare(storeStub, "removed", ["v1"])
            tryVerify(() => !findChild(timeline, "timelineClip-one") && !findChild(timeline, "timelineClip-two"))
            verify(findChild(timeline, "timelineClip-other"))
        }

        /** Checks that a locked track cannot be moved or deleted from the keyboard. */
        function test_lockedTrackKeyboard() {
            storeStub.tracks = storeStub.tracks.map(track => track.id === "v1"
                ? Object.assign({}, track, { locked: true }) : track)
            const header = findChild(timeline, "timelineTrack-v1")
            mouseClick(header, 12, 12)
            tryVerify(() => header.selected)
            keyClick(Qt.Key_Up)
            keyClick(Qt.Key_Down)
            keyClick(Qt.Key_Delete)
            compare(storeStub.moves.length, 0)
            compare(storeStub.removed.length, 0)
            verify(findChild(timeline, "timelineClip-one"))
        }

        /** Checks that the eye button and context menu share the visible output state. */
        function test_hideAndShowTrack() {
            const visibility = findChild(timeline, "trackVisibility-v1")
            verify(visibility)
            mouseClick(visibility)
            tryVerify(() => findChild(timeline, "timelineClip-one").opacity < 0.6
                && findChild(timeline, "timelineClip-two").opacity < 0.6)
            compare(findChild(timeline, "timelineClip-other").opacity, 1)
            const header = findChild(timeline, "timelineTrack-v1")
            mouseClick(header, 12, 12, Qt.RightButton)
            const option = findChild(timeline, "trackOutputMenuItem")
            tryVerify(() => option?.visible)
            compare(option.text, qsTrId("editor.timeline.showTrack"))
            mouseClick(option)
            tryVerify(() => findChild(timeline, "timelineClip-one").opacity === 1
                && findChild(timeline, "timelineClip-two").opacity === 1)
        }
    }
}
