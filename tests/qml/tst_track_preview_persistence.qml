pragma ComponentBehavior: Bound

import QtQuick
import QtTest
import "../../qml/components"
import "../../qml/timeline"

Item {
    width: 900
    height: 440

    QtObject {
        id: playback
        property real positionUs
        property real durationUs: 8000000
    }

    QtObject {
        id: storeStub
        readonly property var tracks: [
            { id: "lower", kind: "video" }, { id: "upper", kind: "video" }, { id: "audio", kind: "audio" }
        ]
        readonly property var clip: ({ id: "clip", trackId: "lower", inUs: 1000000, outUs: 6000000 })
        property var lastDrop: []

        /**
         * @param {string} id Track ID.
         * @returns {string} A fixture label for the chosen track.
         */
        function trackName(id) { return id }

        /**
         * @param {Array<string>} ids Selected clip IDs.
         * @returns {string} The fixture clip has no link command.
         */
        function clipLinkAction(ids) { return "" }

        /**
         * @param {string} sourceId Dragged clip ID.
         * @param {boolean} fromBin Whether the source is the media bin.
         * @param {number} atUs Placement time in microseconds.
         * @param {string} trackId Target track, if committed.
         * @param {string} edge Track insertion edge, if any.
         * @returns {Object} Proposed tracks and clip for the hover target.
         */
        function previewDrop(sourceId, fromBin, atUs, trackId, edge) {
            const target = edge ? "new" : trackId
            const proposed = edge ? [...tracks, { id: "new", kind: "video" }] : tracks
            return { tracks: proposed, trackNames: { new: "New lane" }, targetTrackId: target, movingIds: [sourceId],
                clips: [Object.assign({}, clip, { trackId: target, inUs: atUs, outUs: atUs + 5000000 })] }
        }

        /**
         * @param {string} sourceId Dragged clip ID.
         * @param {boolean} fromBin Whether the source is the media bin.
         * @param {number} atUs Placement time in microseconds.
         * @param {string} trackId Committed target track.
         * @param {string} edge Track insertion edge, if any.
         * @returns {boolean} Whether the fixture recorded the release.
         */
        function dropOnTimeline(sourceId, fromBin, atUs, trackId, edge) {
            lastDrop = [trackId, edge]
            return true
        }
    }

    TimelineView {
        id: timeline
        anchors.fill: parent
        store: storeStub
        preview: playback
        project: ({ id: "p", tracks: storeStub.tracks, clips: [storeStub.clip] })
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
        name: "TrackPreviewPersistence"
        when: windowShown

        /** @returns {Array<Object>} Release targets after leaving the proposed track. */
        function test_retainsTrackUntilRelease_data() {
            return [
                { tag: "existing", target: ["upper", ""] },
                { tag: "newTrack", target: ["", "videoAbove"] },
                { tag: "outside", target: [] }
            ]
        }

        /**
         * Checks that the lane survives both an existing target and an invalid target.
         * @param {Object} row Final destination for the test drag.
         */
        function test_retainsTrackUntilRelease(row) {
            storeStub.lastDrop = []
            const scroll = timeline.timeline
            const group = scroll.groupFor("video")
            group.contentY = 0
            const source = findChild(timeline, "moveClip-clip")
            const upper = findChild(timeline, "timelineLane-upper")
            const x = scroll.gutterWidth + 120
            const upperTop = upper.mapToItem(scroll, 0, 0).y
            mousePress(source, source.width / 2, source.height / 2)
            mouseMove(scroll, x, upperTop + 3, 25, Qt.LeftButton)
            const name = "dropPreviewTrack-new"
            tryVerify(() => Boolean(findChild(timeline, name)))
            const reserved = findChild(timeline, name)
            const shiftedY = upper.mapToItem(scroll, 0, 0).y
            const existingY = shiftedY + upper.height / 2
            mouseMove(scroll, x, existingY, 25, Qt.LeftButton)
            tryCompare(scroll.dropGesture, "trackId", "upper")
            compare(findChild(timeline, name), reserved)
            compare(upper.mapToItem(scroll, 0, 0).y, shiftedY)
            mouseMove(scroll, 10, existingY, 25, Qt.LeftButton)
            tryCompare(scroll.dropGesture, "trackId", "")
            compare(findChild(timeline, name), reserved)
            compare(upper.mapToItem(scroll, 0, 0).y, shiftedY)
            if (row.tag === "newTrack")
                mouseRelease(scroll, x, reserved.mapToItem(scroll, 0, reserved.height / 2).y)
            else
                mouseRelease(scroll, row.tag === "existing" ? x : 10, existingY)
            compare(storeStub.lastDrop, row.target)
            tryVerify(() => !findChild(timeline, name))
        }
    }
}
