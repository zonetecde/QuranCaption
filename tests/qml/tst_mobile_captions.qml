pragma ComponentBehavior: Bound

import QtQuick
import QtTest
import "../../qml/components"
import "../../qml/editor"

Item {
    id: screen
    width: 390
    height: 780
    property string placedTrack

    QtObject {
        id: playback
        property real positionUs: 3600000
        property real durationUs: 20000000
        property bool playing: false
        /** @param {Object} sink Video sink supplied by the program monitor. */
        function setVideoSink(sink) {}
        /** @param {number} timeUs The requested sequence position. */
        function seek(timeUs) { positionUs = timeUs }
        /** Switches the playback state. */
        function togglePlayback() { playing = !playing }
    }

    EditorView {
        id: editor
        anchors.fill: parent
        mobile: true
        theme: AppTheme {}
        store: ({
            trackName: id => id,
            clipLinkAction: () => "",
            subtitleText: content => content.text,
            previewSubtitleTrack: (start, end, trackId) => trackId || "s",
            quranChapters: () => [{ id: 1, name: "Al-Fatihah" }],
            quranPickerVerse: () => ({ corpusVersion: "fixture", ayahCount: 7, words: ["بِسْمِ", "اللَّهِ"] }),
            appendSubtitleContent: (content, end, start, trackId) => {
                screen.placedTrack = content.kind === "quranFragment" && end - start === 3000000 ? trackId : ""
                return "new-subtitle"
            }
        })
        preview: playback
        project: ({
            id: "phone", title: "Test", initialWorkflow: "recitation", segmentationMode: "manual",
            canvas: { width: 1080, height: 1920 },
            tracks: [{ id: "s", kind: "subtitle" }, { id: "v", kind: "video" }, { id: "a", kind: "audio" }],
            clips: [
                { id: "image", trackId: "v", inUs: 0, outUs: 8000000 },
                { id: "caption", trackId: "s", inUs: 0, outUs: 2000000, content: { kind: "freeText", text: "Test" } }
            ]
        })
    }

    TestCase {
        name: "MobileCaptions"
        when: windowShown

        /** Checks the default workspace, compact controls and timeline view. */
        function test_phoneLayout() {
            const subtitles = findChild(editor, "subtitlesWorkspace")
            const preview = findChild(editor, "programCanvas")
            const word = findChild(editor, "quranWord0")
            const surah = findChild(editor, "quranSurah")
            const ayah = findChild(editor, "quranAyah")
            const play = findChild(editor, "playbackButton")
            const timeline = findChild(editor, "timeline")
            const submit = findChild(editor, "saveSubtitleButton")
            const tabs = findChild(editor, "editorWorkflowTabs")
            tryCompare(subtitles, "visible", true)
            verify(word?.visible, "The Quran picker renders the fixture words")
            tryVerify(() => preview.width > 0)
            compare(surah.mapToItem(editor, 0, 0).y, ayah.mapToItem(editor, 0, 0).y)
            verify(Math.abs(preview.mapToItem(editor, 0, 0).y - word.mapToItem(editor, 0, 0).y) < 70)
            verify(preview.mapToItem(editor, 0, 0).x > word.mapToItem(editor, word.width, 0).x)
            verify(play.height >= 48)
            verify(play.background.height <= 34)
            const snap = findChild(editor, "timelineSnapButton")
            verify(snap.height >= 48 && snap.background.height <= 34)
            verify(submit.mapToItem(editor, 0, 0).y >= timeline.mapToItem(editor, 0, timeline.height).y)
            verify(tabs.mapToItem(editor, 0, 0).y > submit.mapToItem(editor, 0, 0).y)
            verify(timeline.visualLanes.some(lane => lane.kind === "subtitle"))
            verify(timeline.visualLanes.some(lane => lane.kind === "audio"))
            verify(!timeline.visualLanes.some(lane => lane.kind === "video"))

            mouseClick(findChild(editor, "timelineTracksButton"))
            const toggleVideo = findChild(editor, "toggleCaptionVideoTracks")
            tryVerify(() => toggleVideo?.menu.opened && toggleVideo.height > 0)
            mouseClick(toggleVideo)
            tryVerify(() => timeline.visualLanes.some(lane => lane.kind === "video"))

            mouseClick(findChild(editor, "timelineTrack-s"), 8, 8)
            mouseClick(findChild(editor, "nextFrameButton"))
            compare(playback.positionUs, 6600000)
            mouseClick(findChild(editor, "markSubtitleStartButton"))
            compare(subtitles.markedStartUs, playback.positionUs)
            const cancel = findChild(editor, "cancelSubtitleButton")
            tryVerify(() => cancel.visible && cancel.x >= submit.x + submit.width)
            mouseClick(findChild(editor, "nextFrameButton"))
            mouseClick(submit)
            tryCompare(screen, "placedTrack", "s")
            compare(timeline.selectedTrackId, "s")
            compare(subtitles.markedStartUs, -1)
            mouseClick(findChild(editor, "videoEditorTab"))
            tryVerify(() => !subtitles.visible && preview.width > 0)
            verify(timeline.visualLanes.some(lane => lane.kind === "video"))

            screen.width = 320
            screen.height = 640
            waitForRendering(tabs)
            mouseClick(findChild(editor, "subtitlesEditorTab"))
            tryVerify(() => subtitles.visible && preview.width > 0 && submit.visible)
            tryVerify(() => submit.mapToItem(editor, 0, 0).y >= timeline.mapToItem(editor, 0, timeline.height).y
                && submit.mapToItem(editor, 0, submit.height).y <= tabs.mapToItem(editor, 0, 0).y)
            verify(submit.mapToItem(editor, submit.width, 0).x <= editor.width)
            verify(findChild(editor, "markSubtitleStartButton").height >= 48)
        }

        /** Keeps the mobile layout and editing session while rotating and switching tabs. */
        function test_rotationAndTabState() {
            const layout = findChild(editor, "mobileEditorLayout")
            verify(layout)
            const subtitles = findChild(editor, "subtitlesWorkspace")
            const monitor = findChild(editor, "monitor")
            const timeline = findChild(editor, "timeline")
            const tabs = findChild(editor, "editorWorkflowTabs")
            playback.seek(4000000)
            timeline.markRange(true)
            playback.seek(7000000)
            timeline.markRange(false)
            timeline.selectSubtitle("caption")
            subtitles.markedStartUs = 7000000

            screen.height = 390
            screen.width = 820
            waitForRendering(tabs)
            tryVerify(() => tabs.mapToItem(editor, 0, 0).y < subtitles.mapToItem(editor, 0, 0).y)
            mouseClick(findChild(editor, "videoEditorTab"))
            tryVerify(() => monitor.visible && !subtitles.visible)
            mouseClick(findChild(editor, "subtitlesEditorTab"))
            screen.height = 780
            screen.width = 390
            tryVerify(() => subtitles.visible && tabs.mapToItem(editor, 0, 0).y > timeline.mapToItem(editor, 0, 0).y)
            compare(findChild(editor, "mobileEditorLayout"), layout)
            compare(findChild(editor, "timeline"), timeline)
            compare(findChild(editor, "monitor"), monitor)
            compare(findChild(editor, "subtitlesWorkspace"), subtitles)
            compare(timeline.selectedSubtitle.id, "caption")
            compare(timeline.exportRange, { inUs: 4000000, outUs: 7000000 })
            compare(subtitles.markedStartUs, 7000000)
            compare(playback.positionUs, 7000000)
        }
    }
}
