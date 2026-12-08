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
        property real positionUs: 3000000
        property real durationUs: 10000000
    }

    QtObject {
        id: store
        property var tracks: [
            { id: "subtitleLower", kind: "subtitle" }, { id: "subtitleUpper", kind: "subtitle" },
            { id: "videoLower", kind: "video" }, { id: "videoUpper", kind: "video" },
            { id: "audioUpper", kind: "audio" }, { id: "audioLower", kind: "audio" }
        ]
        property string sourceTrack: "subtitleLower"
        property var clip: ({ id: sourceTrack + "-clip", trackId: sourceTrack, inUs: 1500000, outUs: 6500000 })
        property var lastPreview: []
        property var lastDrop: []
        /** Returns a fixture label for the committed track ID. */
        function trackName(id) { return id }
        /** Leaves link commands disabled for this fixture. */
        function clipLinkAction(ids) { return "" }
        /** Records the proposal and returns a projected lane and clip. */
        function previewDrop(sourceId, fromBin, atUs, trackId, edge, selection) {
            lastPreview = [sourceId, fromBin, atUs, trackId, edge, selection]
            const projected = Object.assign({}, clip, { inUs: atUs, outUs: atUs + 5000000, trackId: "new" })
            const kind = tracks.find(track => track.id === sourceTrack).kind
            const lane = { id: "new", kind }
            const atFirst = edge.endsWith("Above") === (kind === "audio")
            const projectedTracks = atFirst ? [lane, ...tracks] : [...tracks, lane]
            return { tracks: projectedTracks, movingIds: [sourceId],
                clips: [projected], targetTrackId: "new", trackNames: { new: "New lane" } }
        }
        /** Records the same request at release without changing the mock model. */
        function dropOnTimeline(sourceId, fromBin, atUs, trackId, edge, selection) {
            lastDrop = [sourceId, fromBin, atUs, trackId, edge, selection]
            return true
        }
    }

    TimelineView {
        id: timeline
        anchors.fill: parent
        store: store
        preview: playback
        project: ({ id: fixtureProjectId, tracks: store.tracks, clips: [store.clip] })
        property string fixtureProjectId: "p"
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
        name: "TrackEdgeDrop"
        when: windowShown

        /** @returns {Array<Object>} Upper and lower drop positions with their expected edges. */
        function test_dropAtTrackEdge_data() {
            return [
                { tag: "subtitleAbove", source: "subtitleUpper", row: 0, edge: "subtitleAbove" },
                { tag: "subtitleBelow", source: "subtitleLower", row: 2, edge: "subtitleBelow" },
                { tag: "topOfRuler", source: "subtitleLower", row: -1, edge: "subtitleAbove" },
                { tag: "videoAbove", source: "videoUpper", row: 2, edge: "videoAbove" },
                { tag: "videoBelow", source: "videoLower", row: 4, edge: "videoBelow", resize: 100 },
                { tag: "audioAbove", source: "audioUpper", row: 4, edge: "audioAbove" },
                { tag: "audioBelow", source: "audioLower", row: 6, edge: "audioBelow" }
            ]
        }

        /**
         * Checks the proposed lane order and the request used on release.
         * @param {Object} row Source clip, boundary and expected edge.
         */
        function test_dropAtTrackEdge(row) {
            store.lastPreview = []
            store.lastDrop = []
            store.sourceTrack = row.source
            const clipId = row.source + "-clip"
            const objectName = "moveClip-" + clipId
            tryVerify(() => Boolean(findChild(timeline, objectName)))
            const clip = findChild(timeline, objectName)
            const scroll = findChild(timeline, "timelineScroll")
            const audio = row.source.startsWith("audio")
            const group = scroll.groupFor(audio ? "audio" : "video")
            group.contentY = 0
            tryVerify(() => clip && clip.width > 0 && clip.height > 0)
            const x = scroll.gutterWidth + 150
            const extraHeight = row.resize || 0
            const originalClipHeight = clip.height
            if (extraHeight) {
                const lane = findChild(timeline, "timelineLane-" + row.source)
                const originalContentHeight = group.contentHeight
                const grip = findChild(timeline, "trackResize-" + row.source)
                verify(grip)
                const press = grip.mapToItem(scroll, 25, grip.height / 2)
                mousePress(grip, 25, grip.height / 2)
                mouseMove(scroll, press.x, press.y + extraHeight, 25, Qt.LeftButton)
                mouseRelease(scroll, press.x, press.y + extraHeight)
                tryVerify(() => Math.abs(lane.height - (originalClipHeight + 6 + extraHeight)) <= 1)
                compare(scroll.laneGeometry.preferredHeight("videoUpper"), scroll.trackHeight)
                compare(clip.height, lane.height - 6)
                verify(group.contentHeight > originalContentHeight)
                tryCompare(scroll.groupFor("audio"), "height", 2 * scroll.trackHeight)
            }
            const localRow = row.row - (audio ? 4 : 0)
            const localY = group.lanes[localRow] ? group.lanes[localRow].top + 3 : group.committedHeight - 3
            group.contentY = Math.max(0, Math.min(localY + 27 - group.height, group.contentHeight - group.height))
            const y = row.row < 0 ? 2 : group.topInTimeline + localY - group.contentY
            if (extraHeight)
                compare(scroll.dropGesture.destinationAt(Qt.point(x, y - 25), ["video"], false, true),
                    { trackId: row.source, edge: "" })
            mousePress(clip, clip.width / 2, clip.height / 2)
            mouseMove(scroll, x, y, 25, Qt.LeftButton)
            const newTrackPreview = findChild(timeline, "dropPreviewTrack-new")
            const hasGhost = Boolean(newTrackPreview?.visible)
            const newTrackY = newTrackPreview?.y
            const ghostY = findChild(timeline, "movePreview-" + clipId)?.y
            const newRow = timeline.visualLanes.findIndex(lane => lane.id === "new")
            mouseRelease(scroll, x, y)
            tryVerify(() => store.lastPreview[4] === row.edge, 1000)
            compare(store.lastPreview[0], clipId)
            compare(store.lastPreview[3], "")
            verify(hasGhost)
            compare(newRow, Math.max(0, row.row))
            compare(ghostY, newTrackY + 3)
            compare(store.lastDrop, store.lastPreview)
            tryVerify(() => !findChild(timeline, "dropPreviewTrack-new"))
            if (extraHeight) {
                timeline.fixtureProjectId = "another"
                tryVerify(() => findChild(timeline, objectName)?.height === originalClipHeight)
            }
        }
    }
}
