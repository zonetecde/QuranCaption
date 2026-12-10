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
                assets: [{id: "sound", name: "Untitled.mp3"}], tracks: [], clips: []})
            property var projects: []
            property string errorMessage
            property bool canUndo: false
            property bool canRedo: false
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
        /** Verifies rendered label colors on selected rows, choices and primary actions. @returns {void} */
        function test_darkControls() {
            const root = window.contentItem
            tryVerify(() => findChild(root, "mediaAsset-sound")?.highlighted)
            const row = findChild(root, "mediaAsset-sound")
            compare(row.contentItem.color, window.theme.text)
            row.forceActiveFocus(Qt.TabFocusReason)
            compare(row.contentItem.color, window.theme.text)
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
    }
}
