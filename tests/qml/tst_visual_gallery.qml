pragma ComponentBehavior: Bound
import QtQuick
import QtTest
import "../../qml/components"
import "../../qml/media"

Item {
    id: screen
    width: 540; height: 640
    ListModel { id: rows }
    QtObject {
        id: service
        property int requests: 0
        property bool busy: false
        property bool more: false
        property string status: ""
        /** Records one asynchronous request until the test supplies its result. @returns {void} */
        function loadMore() { ++requests; busy = true }
    }
    VisualGallery {
        id: gallery
        width: 320; height: 240
        theme: AppTheme {}
        library: service
        model: rows
    }
    SignalSpy { id: drag; target: gallery; signalName: "sourceDragged" }
    SignalSpy { id: drop; target: gallery; signalName: "sourceDropped" }
    SignalSpy { id: open; target: gallery; signalName: "selected" }

    TestCase {
        name: "VisualGallery"
        when: windowShown
        /** Adds fresh sample records to the current page. @param {number} count @returns {void} */
        function append(count) {
            for (let i = 0; i < count; ++i) {
                const n = rows.count
                rows.append({sourceItem:{sourceId:"id" + n, type:"video", title:"Card " + n, author:"",
                    thumbnail:"", url:"", provider:["pinterest","pexels","pixabay"][n % 3]}})
            }
        }
        /** Restores the empty single-provider gallery before each interaction. @returns {void} */
        function init() {
            gallery.visible = true
            gallery.width = 320; gallery.height = 240
            service.more = false; service.busy = false; service.status = ""; service.requests = 0
            rows.clear(); drag.clear(); drop.clear(); open.clear()
            mouseMove(screen, 510, 610)
            wait(30)
        }
        /** Fills empty filtered pages, then fetches only once per arrival at the bottom. @returns {void} */
        function test_paging() {
            service.more = true
            tryCompare(service, "requests", 1)
            verify(findChild(gallery, "visualSkeletons").height > 0)
            service.busy = false
            tryCompare(service, "requests", 2)
            append(12); service.busy = false
            wait(60)
            compare(service.requests, 2)
            gallery.positionViewAtEnd()
            tryCompare(service, "requests", 3)
            service.busy = false
            tryCompare(service, "requests", 4)
            append(8); service.busy = false
            wait(50)
            compare(service.requests, 4)
            verify(gallery.contentY > 0)
            gallery.positionViewAtEnd()
            tryCompare(service, "requests", 5)
        }
        /** Pauses automatic paging on errors, hidden panels and exhaustion. @returns {void} */
        function test_pauses() {
            service.status = "network"; service.more = true; wait(40)
            compare(service.requests, 0)
            gallery.visible = false; service.status = ""; wait(40)
            compare(service.requests, 0)
            gallery.visible = true
            tryCompare(service, "requests", 1)
            service.more = false; service.busy = false; wait(40)
            compare(service.requests, 1)
        }
        /** Adapts the number of columns to the usable width. @returns {void} */
        function test_columns() {
            gallery.width = 200; compare(gallery.columns, 1)
            gallery.width = 340; compare(gallery.columns, 2)
            gallery.width = 520; compare(gallery.columns, 3)
        }
        /** Opens a clicked card but emits a complete source and scene point for a drag. @returns {void} */
        function test_mouseDrag() {
            append(2); wait(40)
            const card = gallery.itemAtIndex(0)
            mouseClick(card, 18, 18)
            compare(open.count, 1)
            mousePress(card, 18, 18)
            mouseMove(card, 42, 42); mouseMove(card, 80, 68)
            mouseRelease(card, 80, 68)
            verify(drag.count > 0); compare(drop.count, 1); compare(open.count, 1)
            compare(drop.signalArguments[0][0].sourceId, "id0")
            compare(drop.signalArguments[0][1], card.mapToItem(null, 80, 68))
        }
        /** Reparents a single muted hover preview across sources and releases it on hide. @returns {void} */
        function test_hover() {
            append(3); gallery.width = 520; wait(40)
            const loader = findChild(gallery, "visualHoverPreview")
            const spinner = findChild(loader, "visualPreviewSpinner")
            for (let i = 0; i < 3; ++i) {
                const card = gallery.itemAtIndex(i)
                mouseMove(card, 32, 32)
                verify(spinner.visible && !loader.item)
                tryCompare(gallery, "playingCard", card)
                tryVerify(() => !!loader.item)
                compare(loader.parent, card.previewHost)
                verify(findChild(loader.item, "visualVideoPlayer").audioOutput.muted)
                verify(spinner.visible)
            }
            gallery.visible = false
            tryCompare(loader, "item", null)
            verify(!spinner.visible)
        }
        /** Allows a touch flick and tap, and reserves source dragging for a held card. @returns {void} */
        function test_touchDrag() {
            append(12); wait(40)
            const touch = touchEvent(screen)
            touch.press(0, screen, 65, 160).commit()
            wait(25)
            touch.move(0, screen, 65, 125).commit()
            touch.move(0, screen, 65, 72).commit()
            wait(25)
            touch.move(0, screen, 65, 40).commit()
            wait(25)
            touch.release(0, screen, 65, 40).commit()
            tryVerify(() => gallery.contentY > 0)
            compare(drag.count, 0)
            gallery.cancelFlick(); gallery.positionViewAtBeginning(); wait(40)
            touch.press(0, screen, 40, 35).commit()
            touch.release(0, screen, 40, 35).commit()
            compare(open.count, 1)
            touch.press(0, screen, 50, 45).commit()
            tryVerify(() => !!gallery.heldCard, Qt.styleHints.mousePressAndHoldInterval + 600)
            touch.move(0, screen, 82, 62).commit()
            touch.move(0, screen, 130, 128).commit()
            touch.release(0, screen, 130, 128).commit()
            verify(drag.count > 0); compare(drop.count, 1)
            compare(drop.signalArguments[0][0].sourceId, "id0")
            compare(open.count, 1)
            tryCompare(gallery, "heldCard", null)
        }
    }
}
