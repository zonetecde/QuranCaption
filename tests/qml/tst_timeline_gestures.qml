pragma ComponentBehavior: Bound

import QtQuick
import QtTest
import "../../qml/components"
import "../../qml/timeline"

Item {
    id: suite
    width: 900
    height: 360

    QtObject {
        id: playback
        property real positionUs: 3000000
        property real durationUs: 20000000
        /** Moves the mock playhead to the requested project time. */
        function seek(timeUs) { positionUs = timeUs }
    }

    QtObject {
        id: storeStub
        property var tracks: [{ id: "v", kind: "video" }]
        property var clip: ({ id: "c", assetId: "a", trackId: "v", inUs: 1500000, outUs: 6500000, sourceInUs: 0 })
        property var markers: [{ id: "m", timeUs: 3000000, name: "Existing" }]
        property var lastPreview: []
        property var lastDrop: []
        property var lastSaved: []
        /** Uses the IDs as mock track labels. */
        function trackName(id) { return id }
        /** Leaves link commands disabled for this single-clip fixture. */
        function clipLinkAction(ids) { return "" }
        /** Captures the preview request and projects a clip at its requested start. */
        function previewDrop(sourceId, fromBin, atUs, trackId, edge, selection) {
            lastPreview = [sourceId, fromBin, atUs, trackId, edge, selection]
            const projected = Object.assign({}, clip, {
                inUs: atUs, outUs: atUs + 5000000, trackId: trackId
            })
            return { tracks: tracks, movingIds: [clip.id], clips: [projected], targetTrackId: trackId }
        }
        /** Captures the committed request for comparison with the preview. */
        function dropOnTimeline(sourceId, fromBin, atUs, trackId, edge, selection) {
            lastDrop = [sourceId, fromBin, atUs, trackId, edge, selection]
            return true
        }
        /** Captures the marker edited at the mock playhead. */
        function saveMarker(id, timeUs, name) {
            lastSaved = [id, timeUs, name]
            return true
        }
    }

    TimelineView {
        id: timeline
        anchors.fill: parent
        store: storeStub
        preview: playback
        project: ({ id: "p", tracks: storeStub.tracks, clips: [storeStub.clip], markers: storeStub.markers })
        assets: [{ id: "a", name: "Video", streams: [{ kind: "video", index: 0, durationUs: 20000000 }] }]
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
        name: "TimelineGestureAndNavigation"
        when: windowShown

        /** Checks that the Tracks button toggles its menu and outside clicks dismiss it. */
        function test_tracksMenuToggle() {
            const button = findChild(timeline, "timelineTracksButton")
            verify(button)
            mouseClick(button)
            tryCompare(timeline, "contextMenuOpen", true)
            mouseClick(button)
            tryCompare(timeline, "contextMenuOpen", false, 1000)
            mouseClick(button)
            tryCompare(timeline, "contextMenuOpen", true)
            mouseClick(timeline, 5, timeline.height - 5)
            tryCompare(timeline, "contextMenuOpen", false)
        }

        /** The available empty lane retains its visible name from the English catalog. */
        function test_placeholderLaneName() {
            const placeholder = findChild(timeline, "timelineTrack-")
            verify(placeholder)
            compare(placeholder.trackName, qsTrId("editor.timeline.subtitles"))
        }

        /** The new QML boundaries keep live drag and release on a shared request. */
        function test_clipGesture() {
            const clip = findChild(timeline, "moveClip-c")
            const scroll = findChild(timeline, "timelineScroll")
            verify(waitForRendering(clip))
            const x = clip.width / 2
            const y = clip.height / 2
            mousePress(clip, x, y)
            mouseMove(clip, x + 20, y, 25, Qt.LeftButton)
            tryVerify(() => storeStub.lastPreview.length === 6)
            compare(storeStub.lastPreview[0], "c")
            compare(storeStub.lastPreview[3], "v")
            tryVerify(() => findChild(timeline, "movePreview-c")?.visible)
            mouseRelease(clip, x + 20, y)
            compare(storeStub.lastDrop, storeStub.lastPreview)
            tryVerify(() => !findChild(timeline, "movePreview-c"))
            const originalZoom = timeline.zoomLevel
            mouseWheel(scroll, scroll.width / 2, scroll.height / 2, 0, 120, Qt.NoButton, Qt.ControlModifier)
            compare(timeline.zoomLevel, originalZoom * 1.25)
        }

        /** Bin preview and release use the same coordinates and cleanup clears the ghost. */
        function test_assetGesture() {
            const scroll = findChild(timeline, "timelineScroll")
            const ruler = findChild(timeline, "timelineRuler")
            const position = scroll.mapToItem(null, scroll.gutterWidth + 120, ruler.height + scroll.trackHeight * 1.5)
            timeline.previewAssetDrop(timeline.assets[0], position)
            tryVerify(() => findChild(timeline, "movePreview-c")?.visible)
            compare(storeStub.lastPreview[0], "a")
            verify(storeStub.lastPreview[1])
            timeline.dropAsset("a", position)
            compare(storeStub.lastDrop, storeStub.lastPreview)
            tryVerify(() => !findChild(timeline, "movePreview-c"))
        }

        /** A marker shortcut opens the draft, routes save, and range keys stay connected. */
        function test_markerAndRange() {
            timeline.forceActiveFocus()
            playback.positionUs = 3000000
            keyClick(Qt.Key_M)
            const input = findChild(timeline, "timelineMarkerName")
            tryVerify(() => input.visible && input.activeFocus)
            compare(input.text, "Existing")
            input.text = "Updated"
            keyClick(Qt.Key_Return)
            tryCompare(storeStub, "lastSaved", ["m", 3000000, "Updated"])
            tryVerify(() => !timeline.contextMenuOpen)
            keyClick(Qt.Key_I)
            playback.positionUs = 5000000
            keyClick(Qt.Key_O)
            compare(timeline.exportRange, { inUs: 3000000, outUs: 5000000 })
            keyClick(Qt.Key_X, Qt.ControlModifier | Qt.ShiftModifier)
            verify(timeline.exportRange === null)
        }
    }
}
