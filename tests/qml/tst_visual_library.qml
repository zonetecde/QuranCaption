pragma ComponentBehavior: Bound
import QtQuick
import QtQuick.Controls
import QtTest
import "../../qml/components"
import "../../qml/media"

Item {
    id: scene
    width: 380; height: 520
    ListModel {
        id: catalogue
        property var latest: ({})
        property string query: ""
        property string source: ""
        property string status: ""
        property bool busy: false
        property bool more: false
        /** Records the actual native-facing search parameters. */
        function search(provider: string, text: string, filters: var) {
            source = provider
            query = text
            latest = filters
        }
        /** Maps canvas dimensions to the effective orientation. */
        function orientation(w: int, h: int): string {
            return w === h ? "square" : w > h ? "landscape" : "portrait"
        }
    }
    VisualLibraryPanel {
        id: browser
        anchors.fill: parent
        library: catalogue
        theme: AppTheme {}
        canvas: ({width:1080, height:1920})
        onFilterChanged: (key, value) => filters = Object.assign({}, filters, {[key]: value})
    }
    TestCase {
        name: "VisualLibrary"
        when: windowShown
        /** Opening a card autoplays only videos and releases the player when the sheet closes. @returns {void} */
        function test_cardDetails() {
            const gallery = findChild(browser, "visualGallery")
            // Two raw YUV frames exercise the video sink without a remote server or binary fixture.
            const clip = "data:application/octet-stream;base64," + Qt.btoa("YUV4MPEG2 W2 H2 F2:1 Ip A1:1 C420\nFRAME\nvvvvvvFRAME\nyyyymm")
            const samples = [["pinterest", "video"], ["pexels", "photo"], ["pixabay", "video"]]
            for (const [provider, type] of samples)
                catalogue.append({sourceItem: {sourceId: provider, title: "Test", provider, type,
                    url: clip, pageUrl: "https://example.org/", width: 1280, height: 720}})
            for (const [index, [provider, type]] of samples.entries()) {
                tryVerify(() => !!gallery.itemAtIndex(index))
                const card = gallery.itemAtIndex(index)
                waitForPolish(gallery)
                mouseMove(card, 16, 16)
                const hover = findChild(gallery, "visualHoverPreview")
                const spinner = findChild(hover, "visualPreviewSpinner")
                compare(spinner.visible, type === "video")
                verify(!hover.item)
                if (type === "video") {
                    tryVerify(() => hover.item?.sourceRect.width > 0)
                    compare(spinner.visible, false)
                }
                mouseClick(card)
                tryVerify(() => browser.selected?.provider === provider)
                const overlay = browser.Overlay.overlay
                const link = findChild(overlay, "visualSourceLink")
                tryVerify(() => link?.visible)
                compare(link.text, qsTrId("visual.openOn").arg(qsTrId("visual." + provider)))
                const preview = findChild(overlay, "visualDetailPreview")
                compare(spinner.visible, false)
                const detailSpinner = findChild(preview, "visualPreviewSpinner")
                tryVerify(() => !!preview?.item === (type === "video"), 2000, provider)
                if (preview.item) {
                    const player = findChild(preview.item, "visualVideoPlayer")
                    verify(player.autoPlay && player.audioOutput.muted)
                    tryVerify(() => preview.item.sourceRect.width > 0)
                }
                compare(detailSpinner.visible, false)
                keyClick(Qt.Key_Escape)
                tryVerify(() => !link.visible && !preview.item)
            }
            catalogue.clear()
        }
        /** Cancels a short hover and removes both preview indicators when decoding fails. @returns {void} */
        function test_previewFailure() {
            catalogue.append({sourceItem:{type:"video", provider:"pexels", title:"Broken", url:"data:video/mp4,invalid"}})
            const gallery = findChild(browser, "visualGallery")
            tryVerify(() => gallery.itemAtIndex(0)?.sourceItem?.title === "Broken")
            const card = gallery.itemAtIndex(0)
            const hover = findChild(gallery, "visualHoverPreview")
            const spinner = findChild(hover, "visualPreviewSpinner")
            mouseMove(card, 15, 15)
            verify(spinner.visible)
            mouseMove(browser, 4, 4)
            verify(!spinner.visible && !hover.item)
            mouseMove(card, 15, 15)
            verify(spinner.visible)
            tryVerify(() => !spinner.visible && !hover.item)
            mouseClick(card)
            const detail = findChild(browser.Overlay.overlay, "visualDetailPreview")
            tryVerify(() => !detail.requested && !detail.item && browser.selected?.title === "Broken")
            verify(!findChild(detail, "visualPreviewSpinner").visible)
            keyClick(Qt.Key_Escape)
            catalogue.clear()
        }
        /** Clears pending searches only on a provider change and keeps the selected media type. @returns {void} */
        function test_providerSwitch() {
            const header = findChild(browser, "visualProviderHeader")
            const search = findChild(browser, "visualSearch")
            const type = findChild(browser, "visualMediaType")
            compare(type.currentText, qsTrId("visual.videos"))
            type.forceActiveFocus()
            keyClick(Qt.Key_Down)
            tryCompare(type, "currentText", qsTrId("visual.images"))
            tryVerify(() => catalogue.latest.type === "photo")
            for (const provider of ["pexels", "pixabay", "pinterest"]) {
                search.forceActiveFocus()
                keyClick(Qt.Key_X)
                header.chosen(browser.provider)
                compare(search.text, "x")
                header.chosen(provider)
                tryCompare(catalogue, "source", provider)
                compare(search.text, "")
                compare(catalogue.query, "")
                compare(header.currentText, qsTrId("visual." + provider))
                compare(catalogue.latest.type, "photo")
            }
            browser.filters = {}
            tryCompare(type, "currentText", qsTrId("visual.videos"))
            tryVerify(() => catalogue.latest.type === "video")
        }
        /** Auto follows canvas changes while explicit orientation survives them and other filters. */
        function test_autoAndExplicitFilters() {
            tryCompare(catalogue, "source", "pinterest")
            compare(catalogue.latest.type, "video")
            compare(catalogue.latest.orientation, "portrait")
            browser.canvas = {width:1920, height:1080}
            tryVerify(() => catalogue.latest.orientation === "landscape")
            browser.filters = {duration:"medium", resolution:1080}
            tryVerify(() => catalogue.latest.duration === "medium" && catalogue.latest.orientation === "landscape")
            browser.filters = {orientation:"portrait", resolution:2160, type:"photo"}
            browser.canvas = {width:1000, height:1000}
            tryVerify(() => catalogue.latest.orientation === "portrait" && catalogue.latest.resolution === 2160)
            browser.filters = {orientation:"all"}
            tryVerify(() => catalogue.latest.orientation === "all")
            browser.filters = {orientation:"auto"}
            tryVerify(() => catalogue.latest.orientation === "square")
        }
    }
}
