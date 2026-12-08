pragma ComponentBehavior: Bound

import QtQuick
import QtTest
import "../../qml/components"
import "../../qml/timeline"

Item {
    id: suite
    width: 900
    height: 440

    QtObject {
        id: playback
        property real positionUs
        property real durationUs
    }

    TimelineView {
        id: timeline
        anchors.fill: parent
        store: ({ trackName: id => id })
        preview: playback
        project: ({ id: "p", tracks: [
            { id: "sub", kind: "subtitle" }, { id: "video1", kind: "video" },
            { id: "video2", kind: "video" }, { id: "audio", kind: "audio" }
        ] })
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
        name: "TrackProportions"
        when: windowShown

        /** Reserves extra drop space only in the compatible pane and only while dragging. */
        function test_bottomDropSpace() {
            const picture = findChild(timeline, "timelinePictureGroup")
            const audio = findChild(timeline, "timelineAudioGroup")
            const drop = timeline.timeline.dropGesture
            tryCompare(picture, "committedHeight", picture.height)
            compare(audio.committedHeight, audio.height)
            drop.draft = { point: Qt.point(0, 0), kinds: ["video"], allowNewTrack: true, fromBin: false }
            compare(picture.contentHeight, picture.height + 10)
            compare(audio.contentHeight, audio.height)
            drop.clearDraft()
            compare(picture.contentHeight, picture.height)
        }

        /** Fills both panes without losing the relative heights set by the track grip and divider. */
        function test_fillTracksProportionally() {
            const picture = findChild(timeline, "timelinePictureGroup")
            const audio = findChild(timeline, "timelineAudioGroup")
            const video = findChild(timeline, "timelineLane-video2")
            const neighbor = findChild(timeline, "timelineLane-video1")
            const audioLane = findChild(timeline, "timelineLane-audio")
            const grip = findChild(timeline, "trackResize-video2")
            const press = grip.mapToItem(timeline, 25, grip.height / 2)
            const initialHeight = video.height
            mousePress(timeline, press.x, press.y)
            mouseMove(timeline, press.x, press.y + 24, 25, Qt.LeftButton)
            mouseRelease(timeline, press.x, press.y + 24)
            tryVerify(() => video.height > initialHeight && video.height > neighbor.height)
            tryVerify(() => Math.abs(audioLane.height - neighbor.height) <= 1)
            const adjustedHeight = video.height
            const videoRatio = video.height / neighbor.height
            const audioRatio = audioLane.height / neighbor.height

            suite.height += 80
            tryVerify(() => video.height > adjustedHeight, 1000)
            tryCompare(picture, "contentHeight", picture.height)
            tryCompare(audio, "contentHeight", audio.height)
            verify(Math.abs(video.height - neighbor.height * videoRatio) < 3)
            verify(Math.abs(audioLane.height - neighbor.height * audioRatio) < 3)

            const divider = findChild(timeline, "timelineGroupDivider")
            const dividerStart = divider.mapToItem(timeline, divider.width / 2, divider.height / 2)
            const audioHeight = audio.height
            mousePress(timeline, dividerStart.x, dividerStart.y)
            mouseMove(timeline, dividerStart.x, dividerStart.y - 36, 25, Qt.LeftButton)
            mouseRelease(timeline, dividerStart.x, dividerStart.y - 36)
            tryVerify(() => audio.height > audioHeight)
            const customShare = audio.height / (picture.height + audio.height)
            const customAudioRatio = audioLane.height / neighbor.height
            suite.height += 100
            tryVerify(() => Math.abs(audio.height / (picture.height + audio.height) - customShare) < 0.02)
            tryCompare(picture, "contentHeight", picture.height)
            tryCompare(audio, "contentHeight", audio.height)
            verify(Math.abs(video.height - neighbor.height * videoRatio) < 3)
            verify(Math.abs(audioLane.height - neighbor.height * customAudioRatio) < 3)

            const roomyHeight = suite.height
            suite.height = 250
            tryVerify(() => picture.contentHeight > picture.height + 20)
            picture.contentY = 20
            suite.height = roomyHeight
            tryCompare(picture, "contentY", 0)
        }
    }
}
