pragma ComponentBehavior: Bound
import QtQuick
import QtTest
import "../../qml/components"
import "../../qml/media"

Item {
    width: 360
    height: 640
    QtObject {
        id: catalogue
        property var reciters: [{slug: "rec", label: "Reciter", chapters: [1, 2], timed: [1]},
            {slug: "other", label: "Second voice", chapters: [1], timed: []}]
        property var chapters: [{id: 1, name: "Al-Fatihah", ayahCount: 7}, {id: 2, name: "Al-Baqarah", ayahCount: 286}]
        property var recording: ({})
        property bool busy: false
        property string error
        property string provider
        property var prepared
        signal catalogChanged()
        signal ready(var source)
        /** @param {string} source Selected provider. @returns {void} */
        function load(source: string) { provider = source; recording = {}; catalogChanged() }
        /** Returns the requested audio or timed recording. */
        function select(reciter: var, surah: int, timed: bool) { recording = {audio:true, timed:timed && reciter.timed.includes(surah)} }
        /** @param {number} first Start verse. @param {number} last End verse. @param {Object} options Placement settings. @returns {void} */
        function prepare(first: int, last: int, options: var) { prepared = options }
        /** Releases a pending request when the panel closes. */
        function cancel() {}
    }
    RecitationPanel {
        id: form
        anchors.fill: parent
        theme: AppTheme {}
        library: catalogue
        project: ({id:"caption"})
    }
    SignalSpy { id: imports; target: form; signalName: "importRequested" }
    TestCase {
        name: "RecitationWorkflow"
        when: windowShown
        /** Restores the recitation project and its first recording. @returns {void} */
        function init() {
            form.project = {id:"recitation", quranTrackId:"quran"}
            form.slug = "rec"
            form.selectChapter(1)
            form.positionUs = 2400000
            imports.clear()
        }
        /** The checkbox requires both a Qur'an track and verified timing for this chapter. @returns {void} */
        function test_timingFollowsRecording() {
            const toggle = findChild(form, "includeRecitationSubtitles")
            compare(catalogue.provider, "QUA")
            tryCompare(toggle, "visible", true)
            form.selectChapter(2)
            tryCompare(toggle, "visible", false)
            verify(!form.withTiming)
            form.project = {id:"another-caption"}
            form.selectChapter(1)
            tryCompare(toggle, "visible", false)
        }
        /** Each placement action keeps its position while provider metadata resolves. @returns {void} */
        function test_placement() {
            for (const chapter of [1, 2]) {
                form.selectChapter(chapter)
                for (const atStart of [true, false]) {
                    form.positionUs = 2400000
                    const button = findChild(form, atStart ? "recitationAtStart" : "recitationAtCursor")
                    verify(button.enabled)
                    mouseClick(button)
                    compare(catalogue.prepared.timed, chapter === 1)
                    form.positionUs = 9000000
                    catalogue.ready({url: "https://example.org/audio"})
                    compare(imports.signalArguments[imports.count - 1][0].anchorUs, atStart ? 0 : 2400000)
                }
            }
        }
        /** Either recording can be found through the editor's existing search interaction. @returns {void} */
        function test_recordingSearch() {
            const picker = findChild(form, "recitationRecording")
            const results = findChild(picker, "recitationRecordingResults")
            mouseClick(picker)
            tryVerify(() => findChild(picker, "recitationRecordingSearch").activeFocus)
            keyClick(Qt.Key_Z)
            compare(results.count, 0)
            keyClick(Qt.Key_Backspace)
            compare(results.count, 2)
            tryVerify(() => results.itemAtIndex(1) !== null)
            compare(results.itemAtIndex(0).Accessible.description, qsTrId("recitations.timedChapters"))
            compare(results.itemAtIndex(1).Accessible.description, qsTrId("recitations.audioOnly"))
            keyClick(Qt.Key_Down)
            keyClick(Qt.Key_Return)
            compare(form.slug, "other")
            compare(form.withTiming, false)
        }
    }
}
