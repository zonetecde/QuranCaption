pragma ComponentBehavior: Bound

import QtQuick
import QtTest
import "../../qml/components"
import "../../qml/timeline"

Item {
    width: 900
    height: 480

    QtObject {
        id: playback
        property real positionUs: 3000000
        property real durationUs: 20000000
    }

    QtObject {
        id: storeStub
        readonly property var tracks: [
            ...Array.from({ length: 5 }, (_, i) => ({ id: "s" + i, kind: "subtitle" })),
            ...Array.from({ length: 5 }, (_, i) => ({ id: "v" + i, kind: "video" })),
            ...Array.from({ length: 7 }, (_, i) => ({ id: "a" + i, kind: "audio" }))
        ]
        property var lastDrop: []
        /**
         * @param {string} id Track ID.
         * @returns {string} A fixture label for the chosen track.
         */
        function trackName(id) { return id }
        /**
         * @param {string} sourceId Dragged asset ID.
         * @param {boolean} fromBin Whether the source is the media bin.
         * @param {number} atUs Placement time in microseconds.
         * @param {string} trackId Target audio track.
         * @returns {Object} A linked import plan that spans both scroll panes.
         */
        function previewDrop(sourceId, fromBin, atUs, trackId) {
            return { tracks, targetTrackId: trackId, movingIds: ["linked-video", "linked-audio"], clips: [
                { id: "linked-video", trackId: "v4", inUs: atUs, outUs: atUs + 3000000 },
                { id: "linked-audio", trackId: trackId, inUs: atUs, outUs: atUs + 3000000 }
            ] }
        }
        /**
         * @param {string} sourceId Dragged asset ID.
         * @param {boolean} fromBin Whether the source is the media bin.
         * @param {number} atUs Placement time in microseconds.
         * @param {string} trackId Target track ID.
         * @param {string} edge Track insertion edge, if any.
         * @returns {boolean} Whether the fixture recorded the release.
         */
        function dropOnTimeline(sourceId, fromBin, atUs, trackId, edge) {
            lastDrop = [sourceId, trackId, edge]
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
        name: "TrackGroups"
        when: windowShown

        /** Checks the pointer target and both preview clips after independent scrolling. */
        function test_linkedDropWithBothPanesScrolled() {
            const outer = findChild(timeline, "timelineScroll")
            const picture = outer.groupFor("video")
            const audio = outer.groupFor("audio")
            outer.contentX = 120
            picture.contentY = 150
            audio.contentY = 82
            const lane = findChild(timeline, "timelineLane-a2")
            const pointer = lane.mapToItem(outer.contentItem, outer.contentX + outer.gutterWidth + 100, lane.height / 2)
            const drop = outer.dropGesture
            const request = drop.request("asset", ["video", "audio"], true, 2000000, pointer, true)
            compare(drop.destinationAt(request.point, ["video"], false, true), null)
            drop.updateDraft(request)
            tryVerify(() => Boolean(findChild(timeline, "movePreview-linked-audio")))
            const sound = findChild(timeline, "movePreview-linked-audio")
            const image = findChild(timeline, "movePreview-linked-video")
            const videoLane = findChild(timeline, "timelineLane-v4")
            verify(sound.visible && image.visible)
            compare(sound.mapToItem(outer, 0, 0).y, lane.mapToItem(outer, 0, 3).y)
            compare(image.mapToItem(outer, 0, 0).y, videoLane.mapToItem(outer, 0, 3).y)
            compare(sound.mapToItem(outer, 0, 0).x, image.mapToItem(outer, 0, 0).x)
            drop.commit(request)
            compare(storeStub.lastDrop, ["asset", "a2", ""])
        }

        /** Verifies that both wheel targets scroll only the group under the pointer. */
        function test_independentScrollbars() {
            const picture = findChild(timeline, "timelinePictureGroup")
            const audio = findChild(timeline, "timelineAudioGroup")
            verify(picture && audio)
            const ruler = findChild(timeline, "timelineRuler")
            const startY = ruler.mapToItem(timeline, 0, 0).y

            mouseWheel(picture, 300, 30, 0, -120)
            tryVerify(() => picture.contentY > 0)
            tryVerify(() => !picture.moving)
            const pictureY = picture.contentY
            compare(audio.contentY, 0)

            mouseWheel(audio, 300, 30, 0, -120)
            tryVerify(() => audio.contentY > 0)
            tryVerify(() => !audio.moving)
            compare(picture.contentY, pictureY)
            compare(ruler.mapToItem(timeline, 0, 0).y, startY)
        }

        /** Checks the common time axis and the independent vertical divider. */
        function test_sharedTimeAxisAndDivider() {
            const picture = findChild(timeline, "timelinePictureGroup")
            const audio = findChild(timeline, "timelineAudioGroup")
            const divider = findChild(timeline, "timelineGroupDivider")
            verify(picture && audio && divider)
            const outer = findChild(timeline, "timelineScroll")
            const videoLane = findChild(timeline, "timelineLane-v4")
            const audioLane = findChild(timeline, "timelineLane-a0")
            outer.contentX = 0
            const startX = videoLane.mapToItem(timeline, 0, 0).x
            mouseWheel(picture, 300, 30, -120, 0)
            tryVerify(() => outer.contentX > 0)
            tryVerify(() => videoLane.mapToItem(timeline, 0, 0).x < startX)
            compare(videoLane.mapToItem(timeline, 0, 0).x, audioLane.mapToItem(timeline, 0, 0).x)
            const pictureHeight = picture.height
            const audioHeight = audio.height
            mouseDrag(divider, divider.width / 2, divider.height / 2, 0, -35)
            tryVerify(() => audio.height > audioHeight)
            verify(picture.height < pictureHeight)
        }
    }
}
