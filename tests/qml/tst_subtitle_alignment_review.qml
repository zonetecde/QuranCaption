pragma ComponentBehavior: Bound

import QtQuick
import QtQuick.Controls
import QtTest
import "../../qml/components"
import "../../qml/editor"

Item {
    id: screen
    width: 1080
    height: 720
    property var reviewedIds: []
    property string savedId
    property var tracks: [{id: "q", kind: "subtitle"}, {id: "s", kind: "subtitle"}]
    property var fragment: ({kind: "quranFragment", surah: 1, ayah: 1, firstWord: 1, lastWord: 2,
                             reading: "hafs", corpusVersion: "fixture"})
    property var low: ({id: "low", trackId: "q", inUs: 2000000, outUs: 6500000, content: fragment,
        reviewIssue: "lowConfidence", words: [{unit: 0, startUs: 0, endUs: 600000},
                                             {unit: 1, startUs: 1200000, endUs: 3500000}]})
    property var missing: ({id: "missing", trackId: "q", inUs: 8000000, outUs: 9000000,
                            content: fragment, reviewIssue: "missingWords"})
    QtObject {
        id: playback
        property real positionUs: 0
        property real durationUs: 15000000
        property bool playing: false
        /** @param {Object} sink Program monitor target. @returns {void} */
        function setVideoSink(sink) {}
        /** @param {number} timeUs Playhead destination in microseconds. @returns {void} */
        function seek(timeUs) { positionUs = timeUs }
    }
    EditorView {
        id: editor
        anchors.fill: parent
        theme: AppTheme {}
        preview: playback
        store: ({
            quranChapters: () => [{ id: 1, name: "Al-Fatihah" }],
            quranPickerVerse: () => ({words: ["أ", "ب", "ج"], reading: "hafs", corpusVersion: "fixture", wordCount: 3}),
            markSubtitleReviewed: id => screen.reviewedIds = screen.reviewedIds.concat(id),
            trackName: id => id, clipLinkAction: () => "", subtitleText: () => "ب ج",
            appendSubtitleContent: () => "",
            saveSubtitleContent: (id, content, start, end) => { screen.savedId = id; return id }
        })
        project: ({id: "alignment-review-test", title: "Test", initialWorkflow: "recitation", quranTrackId: "q", segmentationMode: "manual",
            tracks: screen.tracks,
            clips: [screen.missing, Object.assign({}, screen.low, {id: "other", trackId: "s"}), screen.low]
                .map(clip => Object.assign({}, clip, {reviewed: screen.reviewedIds.includes(clip.id)}))})
    }
    TestCase {
        name: "SubtitleAlignmentReview"
        when: windowShown
        /** Enters the subtitle workspace at the beginning of the sequence. @returns {void} */
        function init() {
            editor.mobile = false
            screen.tracks = [{id: "q", kind: "subtitle"}, {id: "s", kind: "subtitle"}]
            screen.savedId = ""
            screen.width = 1080
            playback.seek(0)
            screen.reviewedIds = []
            waitForRendering(editor)
            mouseClick(findChild(editor, "subtitlesEditorTab"))
            tryVerify(() => editor.subtitleWorkspace)
            waitForRendering(editor)
        }

        /** Navigation preserves alerts until a manual seek or playback visits the selected cue. @returns {void} */
        function test_reviewNavigation() {
            const panel = findChild(editor, "subtitleReviewPanel")
            verify(panel && panel.visible)
            compare(panel.clips.map(clip => clip.id), ["missing", "low"])
            const timeline = findChild(editor, "timeline")
            const bar = timeline.timeline.ScrollBar.horizontal
            verify(!bar.hovered && bar.policy === ScrollBar.AlwaysOn && bar.contentItem.opacity > 0)
            const subtitles = findChild(editor, "subtitlesWorkspace")
            screen.tracks = screen.tracks.concat(Array.from({length: 8}, (_, i) => ({id: "extra" + i, kind: "subtitle"})))
            const group = timeline.timeline.groupFor("subtitle")
            const quranLane = group.visualLanes.find(lane => lane.id === "q")
            group.contentY = 0
            verify(!findChild(panel, "reviewClip-low").enabled)
            verify(quranLane.top > group.height)
            mouseClick(findChild(panel, "reviewNextClip"))
            compare(timeline.selectedSubtitle.id, "missing")
            compare(subtitles.editing.id, "missing")
            compare(playback.positionUs, screen.missing.inUs)
            compare(findChild(editor, "timelineClip-missing").typeColor, editor.theme.error)
            findChild(timeline, "timelineScrubArea").scrub(timeline.timeline.gutterWidth
                + playback.positionUs / 1000000 * timeline.timeline.pixelsPerSecond)
            compare(panel.clips.length, 1)
            tryVerify(() => group.contentY > 0 && quranLane.top >= group.contentY
                && quranLane.top + quranLane.height / 2 < group.contentY + group.height)
            mouseClick(findChild(panel, "reviewPreviousClip"))
            compare(timeline.selectedSubtitle.id, "low")
            compare(playback.positionUs, screen.low.inUs)
            compare(findChild(editor, "timelineClip-low").typeColor, editor.theme.subtitleStart)
            playback.playing = true
            playback.positionUs += 1000
            playback.playing = false
            compare(panel.clips.length, 0)
            keyClick(Qt.Key_Return)
            tryCompare(screen, "savedId", "low")
        }

        /** Hover and touch reveal only the timed words, using the original edition and clip-local offsets. @returns {void} */
        function test_wordPositions() {
            const clip = findChild(editor, "timelineClip-low")
            verify(clip)
            mouseMove(editor, 5, 5)
            verify(!findChild(clip, "timedWord-0"))
            mouseMove(clip, clip.width / 2, clip.height / 2)
            tryVerify(() => Boolean(findChild(clip, "timedWord-0")))
            const second = findChild(clip, "timedWord-1")
            compare(second.text, "ج")
            compare(second.x, 1.2 * clip.pixelsPerSecond)
            compare(second.width, 2.3 * clip.pixelsPerSecond)
            mouseMove(editor, 5, 5)
            tryVerify(() => !findChild(clip, "timedWord-1"))
            const touch = touchEvent(clip)
            touch.press(0, clip, clip.width / 2, clip.height / 2).commit()
            touch.release(0, clip, clip.width / 2, clip.height / 2).commit()
            compare(clip.singlySelected, true)
            compare(clip.inspectSelection, true)
            tryVerify(() => Boolean(findChild(clip, "timedWord-0")))
            mouseClick(findChild(editor, "timelineClip-missing"))
            tryVerify(() => !findChild(clip, "timedWord-0"))
        }

        /** A narrow phone opens the same queue and returns directly to the target cue. @returns {void} */
        function test_phoneReview() {
            screen.width = 320
            editor.mobile = true
            const button = findChild(editor, "subtitleReviewButton")
            tryVerify(() => button && button.visible && button.width >= 44)
            const settings = findChild(editor, "subtitleReadingSettingsButton")
            verify(settings.mapToItem(editor, settings.width, 0).x <= editor.width)
            mouseClick(button)
            const panel = findChild(editor, "subtitleReviewPanel")
            tryVerify(() => panel.visible && panel.width > 100)
            mouseClick(findChild(panel, "reviewClip-missing"))
            compare(playback.positionUs, screen.missing.inUs)
            compare(findChild(editor, "subtitlesWorkspace").editing.id, "missing")
            tryVerify(() => !panel.visible)
            const save = findChild(editor, "saveSubtitleButton")
            verify(save.enabled && save.visible)
            mouseClick(save)
            tryCompare(screen, "savedId", "missing")
        }
    }
}
