pragma ComponentBehavior: Bound
import QtQuick
import QtTest
import "../../qml" as App

Item {
    App.Main {
        id: window
        width: 1680
        height: 900
        store: QtObject {
            property var currentProject: ({id: "contrast", title: "Test", initialWorkflow: "recitation",
                assets: [{id: "sound", name: "Untitled.mp3"}, {id: "other", name: "audio_quran.mp3"}], tracks: [], clips: []})
            property var projects: []
            property string errorMessage
            property bool canUndo: false
            property bool canRedo: false
            property var insertions: []
            /** Records the asset and position passed to the timeline insertion command. */
            function insertAsset(id, positionUs) { insertions = insertions.concat([[id, positionUs]]) }
        }
        preview: QtObject {
            property string errorMessage
            property real positionUs
            property real durationUs
            property bool playing
            /** Accepts the monitor sink. @param {var} sink @returns {void} */
            function setVideoSink(sink) {}
        }
        segmentation: QtObject {
            readonly property string stage: "idle"
            readonly property bool localAvailable: true
            signal changed()
        }

    }
    TestCase {
        name: "ControlContrast"
        when: windowShown
        /** Checks the centered project title and equal tab widths at desktop size. @returns {void} */
        function test_workspaceChrome() {
            const title = findChild(window, "chromeProjectTitle")
            verify(title.visible)
            compare(title.text, window.store.currentProject.title)
            verify(Math.abs(title.mapToItem(null, title.width / 2, 0).x - window.width / 2) <= 1)
            const tabs = findChild(window, "editorWorkflowTabs")
            const first = tabs.itemAt(0), last = tabs.itemAt(3)
            verify(tabs.width >= window.width - 24)
            compare(first.width, last.width)
            verify(Math.abs(last.x + last.width - first.x - tabs.availableWidth) <= 1)
        }

        /** Verifies rendered label colors on selected rows, choices and primary actions. @returns {void} */
        function test_darkControls() {
            const root = window.contentItem
            tryVerify(() => findChild(root, "mediaAsset-sound")?.highlighted)
            const row = findChild(root, "mediaAsset-sound")
            compare(findChild(row, "mediaAssetName").color, window.theme.text)
            row.forceActiveFocus(Qt.TabFocusReason)
            compare(findChild(row, "mediaAssetName").color, window.theme.text)
            const add = findChild(root, "importMediaButton")
            compare(add.background.color, window.theme.accent)
            compare(add.contentItem.color, window.theme.accentText)
            verify(!findChild(root, "insertMediaButton"))
            mouseClick(findChild(root, "mediaAsset-other"), 10, 10, Qt.RightButton)
            const menu = findChild(findChild(root, "mediaBin"), "mediaAssetMenu")
            tryCompare(menu, "opened", true)
            compare(menu.assetId, "other")
            verify(!row.highlighted)
            menu.close()
            findChild(root, "subtitlesEditorTab").click()
            findChild(root, "aiSegmentationTab").click()
            findChild(root, "segmentationNext").click()
            const model = findChild(root, "model-0"), device = findChild(root, "device-0")
            verify(model.checked && device.checked)
            compare(device.contentItem.color, window.theme.text)
            compare(model.contentItem.color, window.theme.text)
            const large = findChild(root, "model-1")
            large.click()
            compare(large.contentItem.color, window.theme.text)
            const primary = findChild(root, "alignmentSubmit")
            compare(primary.background.color, window.theme.accent)
            compare(primary.contentItem.color, window.theme.accentText)
        }

        /** Inserts the double-clicked asset once at the program playhead. */
        function test_mediaBinDoubleClick() {
            const root = window.contentItem
            mouseClick(findChild(root, "videoEditorTab"))
            const row = findChild(root, "mediaAsset-other")
            window.preview.positionUs = 2350000
            mouseClick(findChild(root, "mediaAsset-sound"))
            compare(window.store.insertions, [])
            mouseDoubleClickSequence(row)
            tryCompare(window.store, "insertions", [["other", 2350000]])
        }
    }
}
