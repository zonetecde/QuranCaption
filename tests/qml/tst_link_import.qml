pragma ComponentBehavior: Bound
import QtQuick
import QtTest
import "../../qml/components"
import "../../qml/media"

Item {
    id: view
    width: 420
    height: 640
    QtObject {
        id: service
        property string projectId
        property bool busy: false
        property real progress: 0
        property string status
        property string error
        signal start(string project, string url, var options)
        signal cancel()
    }
    LinkImportPanel {
        id: panel
        anchors.fill: parent
        theme: AppTheme {}
        symbolFont: ""
        projectId: "current"
        downloader: service
    }
    SignalSpy { id: requests; target: service; signalName: "start" }
    SignalSpy { id: cancellations; target: service; signalName: "cancel" }
    TestCase {
        name: "LinkImport"
        when: windowShown

        /** Checks the default whole-file import and preserves a selected range across disclosure. @returns {void} */
        function test_advancedRange() {
            const address = findChild(panel, "linkAddress")
            const advanced = findChild(panel, "linkAdvanced")
            const start = findChild(panel, "linkStart")
            const end = findChild(panel, "linkEnd")
            const precise = findChild(panel, "linkPrecise")
            const submit = findChild(panel, "linkSubmit")
            compare(advanced.checked, false)
            compare(start.visible, false)
            compare(submit.enabled, false)
            verify(address.placeholderText.includes("youtube.com/"))
            address.text = "https://example.test/media"
            mouseClick(submit)
            compare(requests.count, 1)
            compare(requests.signalArguments[0][0], "current")
            compare(requests.signalArguments[0][1], address.text)
            compare(requests.signalArguments[0][2], {mode: "audio", quality: 0, start: "", end: "", precise: false})
            mouseClick(advanced)
            tryCompare(start, "visible", true)
            start.text = "0:12"
            end.text = "0:42"
            compare(precise.visible, false)
            findChild(panel, "linkFormat").currentIndex = 1
            tryCompare(precise, "visible", true)
            verify(waitForRendering(precise))
            mouseClick(precise)
            compare(precise.checked, true)
            mouseClick(advanced)
            tryCompare(start, "visible", false)
            compare(advanced.text, qsTrId("media.link.advancedWithRange"))
            verify(waitForRendering(submit))
            mouseClick(submit)
            compare(requests.count, 2)
            compare(requests.signalArguments[1][2], {mode: "video", quality: 0, start: "0:12", end: "0:42", precise: true})
            mouseClick(advanced)
            start.clear()
            end.clear()
            verify(waitForRendering(submit))
            mouseClick(submit)
            compare(requests.count, 3)
            compare(requests.signalArguments[2][2], {mode: "video", quality: 0, start: "", end: "", precise: false})
        }

        /** Checks the button and fields while this project or another project downloads. @returns {void} */
        function test_busyAndCancel() {
            const cancel = findChild(panel, "linkCancel")
            service.projectId = "current"
            service.busy = true
            tryCompare(cancel, "visible", true)
            compare(findChild(panel, "linkAddress").enabled, false)
            compare(findChild(panel, "linkSubmit").enabled, false)
            verify(waitForRendering(cancel))
            mouseClick(cancel)
            compare(cancellations.count, 1)
            service.projectId = "other"
            compare(cancel.visible, false)
            service.busy = false
        }

        /** Verifies that both format selectors remain usable when the panel narrows. @returns {void} */
        function test_responsiveChoices() {
            const format = findChild(panel, "linkFormat")
            const quality = findChild(panel, "linkQuality")
            compare(format.mapToItem(panel, 0, 0).y, quality.mapToItem(panel, 0, 0).y)
            view.width = 300
            verify(waitForRendering(panel))
            verify(quality.mapToItem(panel, 0, 0).y > format.mapToItem(panel, 0, 0).y)
            compare(format.width, quality.width)
            view.width = 420
        }
    }
}
