pragma ComponentBehavior: Bound
import QtQuick
import QtTest
import "../../qml/components"
import "../../qml/segmentation"

Item {
    id: screen
    width: 900
    height: 700

    QtObject {
        id: fakeJob
        property string stage: "idle"
        property string message: ""
        property var preview: []
        property bool localAvailable: true
        property var startedLocal: null
        property var settings
        property int conflictCount: 0
        property bool replaced: false
        property int applied: 0
        property int cancelled: 0
        signal changed()
        /** Records the provider selection and enters the busy state. @param {bool} local */
        function start(local, options) { settings = options; startedLocal = local; stage = "mixing" }
        /** Records review and replacement consent. @param {bool} replace @returns {bool} */
        function apply(replace) { replaced = replace; ++applied; return true }
        /** Records dismissal and clears the pending operation. */
        function cancel() { ++cancelled; stage = "idle"; preview = [] }
    }
    FontLoader { id: hafs; source: "../../assets/quran/Hafs.ttf" }
    SegmentationPanel {
        anchors.fill: parent
        onDismissed: visible = false
        onApplied: visible = false
        id: dialog
        job: fakeJob
        theme: AppTheme {}
        symbolFont: ""
        quranFont: hafs.name
    }

    TestCase {
        name: "SegmentationPanel"
        when: windowShown

        /** Finds the visible control with a translated caption. @param {Item} item @param {string} text @returns {Item} */
        function control(item, text) {
            if (item.visible && item.text === text)
                return item
            for (const child of item.children) {
                const match = control(child, text)
                if (match)
                    return match
            }
            return null
        }

        /** Restores provider availability and counters before each scenario. */
        function init() {
            fakeJob.stage = "idle"
            fakeJob.localAvailable = true
            fakeJob.startedLocal = null
            fakeJob.conflictCount = 0
            fakeJob.replaced = false
            fakeJob.applied = 0
            fakeJob.cancelled = 0
        }
        /** Hides the panel between cases. */
        function cleanup() {
            dialog.visible = false
        }
        /** Supplies phone and desktop dimensions. @returns {Array} */
        function test_cloudReview_data() {
            return [{tag: "phone", w: 320, h: 640, conflicts: 0}, {tag: "desktop", w: 900, h: 700, conflicts: 2},
                    {tag: "phone-cancel", w: 320, h: 640, conflicts: 0, cancel: true}]
        }
        /** Opens the cloud disclosure, reviews a timed result and applies once. @param {Object} data */
        function test_cloudReview(data) {
            screen.width = data.w
            screen.height = data.h
            dialog.visible = true
            compare(dialog.local, false)
            waitForRendering(screen)
            const body = dialog.contentItem
            verify(control(body, qsTrId("segmentation.cloud")).checked)
            verify(control(body, qsTrId("segmentation.cloudNotice")))
            verify(dialog.width <= screen.width && dialog.height <= screen.height)
            const start = control(dialog.footer, qsTrId("segmentation.startCloud"))
            tryVerify(() => start.mapToItem(screen, start.width, start.height).x <= screen.width)
            verify(start.mapToItem(screen, start.width, start.height).y <= screen.height)
            compare(start.contentItem.color, dialog.theme.accentText)
            compare(start.background.color, dialog.theme.accent)
            mousePress(start)
            compare(start.contentItem.color, dialog.theme.accentText)
            verify(start.background.color !== dialog.theme.accentText)
            mouseRelease(start)
            compare(fakeJob.startedLocal, false)
            compare(fakeJob.settings.model, "Base")
            compare(fakeJob.applied, 0)
            verify(!start.enabled)
            compare(start.contentItem.color, dialog.theme.muted)
            fakeJob.preview = [{inUs: 250000, outUs: 3250000, text: "Preview verse",
                                content: {kind: "quranFragment", surah: 2, ayah: 5, firstWord: 1, lastWord: 3}}]
            fakeJob.conflictCount = data.conflicts
            fakeJob.stage = "review"
            verify(!control(body, qsTrId("segmentation.cloudNotice")))
            const apply = control(dialog.footer, qsTrId("segmentation.apply"))
            tryVerify(() => hafs.status === FontLoader.Ready && control(body, "Preview verse")?.font.family === hafs.name)
            verify(control(body, qsTrId("segmentation.range").arg(2).arg(5).arg(2).arg(4)))
            verify(control(body, "0.25 – 3.25"))
            if (data.conflicts) {
                verify(control(body, qsTrId("segmentation.review", 1)))
                verify(!apply.enabled)
                mouseClick(control(body, qsTrId("segmentation.replace").arg(data.conflicts)))
            } else {
                verify(control(body, qsTrId("segmentation.detected", 1)))
                verify(!control(body, qsTrId("segmentation.replace").arg(0)))
                verify(!control(body, qsTrId("segmentation.review", 1)))
            }
            verify(apply.enabled)
            mouseClick(data.cancel ? control(dialog.footer, qsTrId("common.cancel")) : apply)
            tryCompare(dialog, "visible", false)
            compare(fakeJob.applied, data.cancel ? 0 : 1)
            compare(fakeJob.replaced, data.conflicts > 0)
        }

        /** Selects a local engine, stops its job, and reopens on cloud when local is unavailable. */
        function test_localCancel() {
            dialog.visible = true
            mouseClick(control(dialog.contentItem, qsTrId("segmentation.local")))
            verify(dialog.local)
            verify(control(dialog.contentItem, qsTrId("segmentation.localNotice")))
            waitForRendering(screen)
            const run = control(dialog.footer, qsTrId("segmentation.startLocal"))
            compare(run.contentItem.color, dialog.theme.accentText)
            compare(run.background.color, dialog.theme.accent)
            mouseClick(run)
            compare(fakeJob.startedLocal, true)
            mouseClick(control(dialog.footer, qsTrId("segmentation.stop")))
            tryCompare(fakeJob, "cancelled", 1)
            compare(fakeJob.applied, 0)
            fakeJob.localAvailable = false
            dialog.visible = true
            compare(dialog.local, false)
            compare(control(dialog.contentItem, qsTrId("segmentation.local")), null)
        }
    }
}
