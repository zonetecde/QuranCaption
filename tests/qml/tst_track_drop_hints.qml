pragma ComponentBehavior: Bound

import QtQuick
import QtTest
import "../../qml/components"
import "../../qml/timeline"

Item {
    width: 900
    height: 600
    TimelineView {
        id: view
        anchors.fill: parent
        theme: AppTheme {}
        compact: false
        canvas: ({fpsNum: 30, fpsDen: 1})
        linkSequence: "U"
        deleteSequence: "Delete"
        backspaceSequence: "Backspace"
        linkShortcutText: "U"
        deleteShortcutText: "Delete"
        preview: QtObject { property real positionUs: 30000; property real durationUs: 120000000 }
        assets: [{id: "mp3", streams: [{kind: "audio"}]}, {id: "av", streams: [{kind: "video"}, {kind: "audio"}]}]
        property var tracks: []
        project: ({id: "hint-fixture", tracks, clips: tracks.length ? [
            {id: "sound", trackId: "a1", assetId: "mp3", inUs: 1000000, outUs: 5000000}] : []})
        store: QtObject {
            property var lastDrop: null
            property string rejectedTrack: ""
            /** @param {string} id Track ID. @returns {string} The fixture label. */
            function trackName(id) { return id }
            /** @returns {string} No link commands are needed by this fixture. */
            function clipLinkAction() { return "" }
            /** @param {string} source @param {boolean} fromBin @param {number} at @param {string} track
             * @param {string} edge @returns {Object} The fixture's placement plan. */
            function previewDrop(source, fromBin, at, track, edge) {
                if (rejectedTrack && rejectedTrack === track)
                    return {}
                return {tracks: view.tracks, clips: [], movingIds: [], targetTrackId: track, at, edge}
            }
            /** @param {string} source @param {boolean} fromBin @param {number} at @param {string} track
             * @param {string} edge @returns {boolean} Whether the simulated drop was recorded. */
            function dropOnTimeline(source, fromBin, at, track, edge) {
                lastDrop = { at, track, edge }
                return true
            }
        }
    }

    TestCase {
        name: "TrackDropHints"
        when: windowShown
        readonly property var scroll: view.timeline
        readonly property var gesture: scroll.dropGesture

        /** @returns {void} Creates editable tracks and one locked audio track. */
        function init() {
            view.tracks = [{id: "v", kind: "video"}, {id: "a1", kind: "audio"},
                {id: "a2", kind: "audio"}, {id: "locked", kind: "audio", locked: true}]
            view.store.lastDrop = null
            view.store.rejectedTrack = ""
            scroll.contentX = 0
            mouseMove(view, 8, 8)
            waitForRendering(view)
        }

        /** @param {string} id Track ID. @returns {Item} The visible track header. */
        function header(id) { return findChild(view, "timelineTrack-" + id) }

        /** @returns {void} Clicking the selected track header clears its row and clip highlight. */
        function test_toggleTrackByHeader() {
            const audio = header("a1"), clip = findChild(view, "timelineClip-sound")
            mouseClick(audio, 12, 12)
            compare(view.selectedTrackId, "a1")
            verify(audio.selected && clip.selected)
            mouseClick(audio, 12, 12)
            compare(view.selectedTrackId, "")
            verify(!audio.selected && !clip.selected)
        }

        /** The row and header show compatible streams even above an incompatible track. @returns {void} */
        function test_binHintsAndHeaderTime() {
            scroll.contentX = 400
            const video = header("v"), audio = header("a1")
            const overVideo = video.mapToItem(null, video.width + 80, video.height / 2)
            view.previewAssetDrop(view.assets[0], overVideo)
            verify(audio.acceptsSource && header("a2").acceptsSource)
            verify(!header("locked").acceptsSource && !video.acceptsSource && !gesture.placement)
            compare(findChild(view, "timelineLane-a1").color, audio.hintColor)
            view.store.rejectedTrack = "a2"
            view.previewAssetDrop(view.assets[1], overVideo)
            verify(audio.acceptsSource && video.acceptsSource && !header("a2").acceptsSource)
            const atHeader = audio.mapToItem(null, 8, 3)
            view.previewAssetDrop(view.assets[0], atHeader)
            compare(gesture.placement.targetTrackId, "a1")
            compare(gesture.placement.at, 0)
            view.dropAsset("mp3", atHeader)
            compare(view.store.lastDrop, {at: 0, track: "a1", edge: ""})
            verify(!audio.acceptsSource)
        }

        /** Checks ordinary clip hover, then moves that clip to another header at zero. @returns {void} */
        function test_hoverAndMoveClip() {
            const body = findChild(view, "moveClip-sound"), audio = header("a2")
            mouseMove(body, body.width / 2, body.height / 2)
            tryVerify(() => findChild(view, "timelineClip-sound").hovered)
            compare(gesture.hints.eligible.size, 0)
            mouseMove(view, 8, 8)
            tryVerify(() => !audio.acceptsSource)
            mousePress(body, body.width / 2, body.height / 2)
            mouseMove(audio, 8, audio.height / 2, 20, Qt.LeftButton)
            tryVerify(() => gesture.placement?.targetTrackId === "a2")
            verify(audio.acceptsSource && !header("v").acceptsSource && !header("locked").acceptsSource)
            compare(gesture.placement.at, 0)
            mouseRelease(audio, 8, audio.height / 2)
            compare(view.store.lastDrop, {at: 0, track: "a2", edge: ""})
            compare(gesture.hints.eligible.size, 0)
        }

        /** An empty audio placeholder can receive a bin clip at zero via its header. @returns {void} */
        function test_placeholderAndOutside() {
            view.tracks = []
            waitForRendering(view)
            const group = scroll.groupFor("audio")
            const center = group.mapToItem(null, 10, group.height / 2)
            view.previewAssetDrop(view.assets[0], center)
            verify(gesture.hints.eligible.has("audio") && !gesture.hints.eligible.has("video"))
            compare(gesture.placement.edge, "audioBelow")
            compare(gesture.placement.at, 0)
            const outside = scroll.mapToItem(null, -5, scroll.height / 2)
            view.previewAssetDrop(view.assets[0], outside)
            compare(gesture.hints.eligible.size, 0)
            view.dropAsset("mp3", outside)
            compare(view.store.lastDrop, null)
        }
    }
}
