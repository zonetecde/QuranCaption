pragma ComponentBehavior: Bound
import QtQuick
import QtTest
import "../../qml/components"
import "../../qml/editor"

Item {
    id: screen
    width: 1280
    height: 780
    readonly property var tracks: [{ id: "v", kind: "video" }, { id: "a", kind: "audio" }]
    ListModel {
        id: catalog
        property bool busy: false
        property bool more: false
        property string status: ""
        /** @returns {string} The fixture uses a landscape canvas. */
        function orientation() { return "landscape" }
        /** Keeps the fixture's single result when the panel requests its initial page. @returns {void} */
        function search() {}
        Component.onCompleted: append({sourceItem: {sourceId: "pin", title: "Evening", provider: "pinterest",
            type: "video", duration: 7, thumbnail: Qt.resolvedUrl("../../assets/quran-caption.png").toString()}})
    }
    QtObject {
        id: transfer
        property var pendingVisual: ({})
        property real progress: -1
        property var release: null
        readonly property bool busy: Boolean(pendingVisual.provider)
        /** @param {Object} source @param {number} at @param {string} track @param {string} edge
         * @returns {Object} Projected destination for the stubbed network result. */
        function previewDrop(source, at, track, edge) {
            return { tracks: screen.tracks, clips: [], movingIds: [], targetTrackId: track, at }
        }
        /** Records the exact drop before starting the simulated asynchronous transfer.
         * @param {Object} source @param {number} at @param {string} track @param {string} edge @returns {void} */
        function acquireForDrop(source, at, track, edge) {
            release = {id: source.sourceId, at, track, edge}
            pendingVisual = source
        }
        /** Removes the pending row on cancellation. @returns {void} */
        function cancel() { pendingVisual = ({}) }
    }
    EditorView {
        id: editor
        anchors.fill: parent
        theme: AppTheme {}
        mediaSources: ({visual: catalog, transfer})
        store: ({trackName: id => id, importing: false, previewDrop: () => ({tracks: screen.tracks, clips: []}),
            dropOnTimeline: () => { transfer.release = {id: "local"} }})
        project: ({id: "gallery-drop", tracks: screen.tracks, clips: [],
            assets: [{id: "local", name: "Evening", streams: [{kind: "video", durationUs: 3000000}]}]})
        preview: QtObject {
            property real positionUs: 3000000
            property real durationUs: 60000000
            property bool playing: false
            /** Receives the monitor's output. @param {Object} sink @returns {void} */
            function setVideoSink(sink) {}
        }
    }
    TestCase {
        name: "GalleryTimelineDrop"
        when: windowShown
        /** Escape must discard the whole gesture from either panel, through release. @returns {void} */
        function test_cancelBothSources() {
            const header = findChild(editor, "timelineTrack-v")
            const point = header.mapToItem(screen, header.width + 100, header.height / 2)
            for (const card of [findChild(editor, "mediaAsset-local"), findChild(editor, "visualGallery").itemAtIndex(0)]) {
                verify(card?.visible)
                mousePress(card)
                mouseMove(card, card.width / 2 + 20, card.height / 2, 20, Qt.LeftButton)
                mouseMove(screen, point.x, point.y, 20, Qt.LeftButton)
                tryVerify(() => !!editor.draggedAsset)
                keyClick(Qt.Key_Escape)
                tryCompare(editor, "draggedAsset", null)
                mouseMove(screen, point.x + 36, point.y, 20, Qt.LeftButton)
                compare(editor.draggedAsset, null)
                mouseRelease(screen, point.x + 36, point.y)
                compare(transfer.release, null)
            }
        }
        /** Drags the real gallery card to a timeline lane and checks both panels during transfer. @returns {void} */
        function test_dragToLane() {
            const gallery = findChild(editor, "visualGallery")
            verify(gallery)
            const card = gallery.itemAtIndex(0)
            verify(card?.visible)
            const header = findChild(editor, "timelineTrack-v")
            verify(header?.visible)
            const pos = header.mapToItem(screen, header.width + 140, header.height / 2)
            mousePress(card)
            mouseMove(card, card.width / 2 - 24, card.height / 2, 20, Qt.LeftButton)
            mouseMove(screen, pos.x, pos.y, 20, Qt.LeftButton)
            tryVerify(() => editor.draggedAsset?.sourceId === "pin")
            const timeline = findChild(editor, "timeline")
            const placement = timeline.timeline.dropGesture.placement
            compare(placement?.targetTrackId, "v")
            verify(placement.at > 0)
            mouseRelease(screen, pos.x, pos.y)
            compare(transfer.release, {id: "pin", at: placement.at, track: "v", edge: ""})
            compare(editor.draggedAsset, null)
            const row = findChild(editor, "pendingMediaRow")
            const bar = findChild(row, "pendingMediaProgress")
            verify(row.visible && bar.indeterminate)
            compare(row.sourceItem.thumbnail, card.sourceItem.thumbnail)
            transfer.progress = 0.42
            compare(bar.value, 0.42)
            verify(!bar.indeterminate)
            transfer.cancel()
            verify(!row.visible)
        }
        /** A long press in the phone gallery exposes the timeline until the release. @returns {void} */
        function test_touchOpensDropTarget() {
            screen.width = 430
            editor.mobile = true
            const videoTab = findChild(editor, "videoEditorTab")
            tryVerify(() => videoTab?.visible)
            waitForRendering(videoTab)
            mouseClick(videoTab)
            const sources = findChild(editor, "inspectorTab")
            tryVerify(() => sources?.visible)
            mouseClick(sources)
            const timeline = findChild(editor, "timeline")
            tryCompare(timeline, "visible", false)
            const gallery = findChild(editor, "visualGallery")
            tryVerify(() => gallery?.visible && gallery.itemAtIndex(0))
            const card = gallery.itemAtIndex(0)
            waitForRendering(card)
            const point = card.mapToItem(screen, card.width / 2, card.height / 2)
            verify(point.y > 0 && point.y < screen.height && point.x > 0 && point.x < screen.width,
                "Card center outside the phone: " + point)
            const touch = touchEvent(screen)
            touch.press(0, screen, point.x, point.y).commit()
            tryVerify(() => card.touchArmed, Qt.styleHints.mousePressAndHoldInterval + 600)
            touch.move(0, screen, point.x + 30, point.y + 20).commit()
            touch.move(0, screen, point.x + 34, point.y + 30).commit()
            tryCompare(timeline, "visible", true)
            const header = findChild(editor, "timelineTrack-v")
            const pos = header.mapToItem(screen, 10, header.height / 2)
            touch.move(0, screen, pos.x, pos.y).commit()
            touch.release(0, screen, pos.x, pos.y).commit()
            compare(transfer.release, {id: "pin", at: 0, track: "v", edge: ""})
            tryCompare(timeline, "visible", false)
            transfer.cancel()
        }
    }
}
