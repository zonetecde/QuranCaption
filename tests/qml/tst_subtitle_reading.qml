pragma ComponentBehavior: Bound

import QtQuick
import QtTest
import "../../qml/components"
import "../../qml/editor"

Item {
    id: screen
    width: 1380
    height: 700
    property bool placementAllowed: true

    QtObject {
        id: playback
        property real positionUs: 0
        property real durationUs: 2000000
        property real playbackRate: 1
        property bool playing: false
        /** @param {Object} sink Monitor sink supplied by the editor. */
        function setVideoSink(sink) {}
    }

    EditorView {
        id: editor
        anchors.fill: parent
        preview: playback
        theme: AppTheme {}
        project: ({ id: "reading-test", title: "Test", initialWorkflow: "recitation", quranTrackId: "subs",
                    tracks: [{id: "subs", kind: "subtitle"}], clips: [] })
        store: ({
            setSegmentationMode: mode => editor.project = Object.assign({}, editor.project, {segmentationMode: mode}),
            appendSubtitleContent: (content, end, start) => {
                editor.project = Object.assign({}, editor.project, {tracks: [{id: "subs", kind: "subtitle"}],
                    clips: [{id: "placed", trackId: "subs", content, inUs: start, outUs: end}]})
                return "placed"
            },
            trackName: () => "Subtitles",
            clipLinkAction: () => "",
            subtitleText: content => content.lastWord === 0 ? "one" : "one two",
            previewSubtitleTrack: () => screen.placementAllowed ? editor.project.quranTrackId : "",
            quranChapters: () => [{ id: 1, name: "Chapter" }],
            quranPickerVerse: () => ({ corpusVersion: "fixture", ayahCount: 1, words: ["one", "two"],
                annotations: [{ translation: "gloss", transliteration: "sound" }, {}] })
        })
    }
    TestCase {
        name: "SubtitleReading"
        when: windowShown
        /** Checks the placement toolbar and the uncommitted cue on a projected track. */
        function test_draftPreview() {
            mouseClick(findChild(editor, "subtitlesEditorTab"))
            mouseClick(findChild(editor, "manualSegmentationTab"))
            const mark = findChild(editor, "markSubtitleStartButton")
            const place = findChild(editor, "saveSubtitleButton")
            const surah = findChild(editor, "quranSurah")
            const ayah = findChild(editor, "quranAyah")
            tryCompare(mark, "y", findChild(editor, "subtitlePresetButton").y)
            tryVerify(() => surah.mapToItem(editor, 0, 0).x >= mark.mapToItem(editor, mark.width, 0).x)
            verify(place.mapToItem(editor, 0, 0).x >= ayah.mapToItem(editor, ayah.width, 0).x)
            compare(place.mapToItem(editor, 0, 0).y, mark.mapToItem(editor, 0, 0).y)
            playback.positionUs = 400000
            mouseClick(mark)
            verify(!place.enabled && !place.highlighted)
            screen.placementAllowed = false
            playback.positionUs = 1200000
            verify(!place.enabled && !place.highlighted)
            screen.placementAllowed = true
            tryVerify(() => place.enabled && place.highlighted)
            const ghost = () => findChild(editor, "subtitleDraftPreview")
            tryVerify(() => ghost()?.visible)
            compare(ghost().row.id, "subs")
            compare(findChild(editor, "timelineTrack-subs").draftTarget, false)
            compare(ghost().clipStartUs, 400000)
            compare(ghost().clipEndUs, 1200000)
            compare(ghost().assetName, "one")
            keyClick(Qt.Key_Up)
            tryCompare(ghost(), "assetName", "one two")
            playback.positionUs = 1600000
            compare(ghost().clipEndUs, 1600000)
            compare(editor.project.clips.length, 0)
            keyClick(Qt.Key_Return)
            tryVerify(() => !ghost())
            const placed = editor.project.clips[0]
            compare(placed.inUs, 400000)
            compare(placed.outUs, 1600000)
            compare(placed.content.lastWord, 1)
            mouseClick(findChild(editor, "videoEditorTab"))
            tryVerify(() => !ghost())
            playback.positionUs = 0
        }

        /** Opens the same reading preferences from the portrait subtitle workspace. */
        function test_mobileSettings() {
            screen.width = 390
            screen.height = 780
            editor.mobile = true
            tryVerify(() => editor.subtitleWorkspace)
            const button = findChild(editor, "subtitleReadingSettingsButton")
            mouseClick(button)
            const popup = findChild(button, "subtitleReadingSettingsPopup")
            tryCompare(popup, "opened", true)
            const slider = findChild(popup.contentItem, "readingRateSlider")
            mouseClick(slider, slider.leftPadding, slider.height / 2)
            compare(playback.playbackRate, 0.75)
            popup.close()
            editor.mobile = false
            screen.width = 1100
            screen.height = 700
        }

        /** Checks the sidebar controls, overlapping held keys and transport scope. */
        function test_readingControls() {
            mouseClick(findChild(editor, "subtitlesEditorTab"))
            mouseClick(findChild(editor, "manualSegmentationTab"))
            editor.reading.setOption("translation", true)
            editor.reading.setOption("transliteration", false)
            const word = findChild(editor, "quranWord0")
            tryCompare(word, "translation", "gloss")
            compare(word.transliteration, "")
            mouseClick(findChild(editor, "showWordTransliteration"))
            compare(word.transliteration, "sound")
            mouseClick(findChild(editor, "showWordTranslation"))
            compare(word.translation, "")
            const slider = findChild(editor, "readingRateSlider")
            for (let i = 0; i < slider.rates.length; ++i) {
                const x = slider.leftPadding + slider.handle.width / 2
                    + i * (slider.availableWidth - slider.handle.width) / slider.to
                mouseClick(slider, x, slider.height / 2)
                compare(playback.playbackRate, slider.rates[i])
            }
            mouseClick(slider)
            compare(playback.playbackRate, 1.5)
            compare(editor.reading.showTranslation, false)
            compare(editor.reading.showTransliteration, true)
            compare(editor.reading.rate, 1.5)
            keyPress(Qt.Key_PageUp)
            compare(playback.playbackRate, 3)
            keyPress(Qt.Key_PageDown)
            keyRelease(Qt.Key_PageUp)
            compare(playback.playbackRate, 3)
            keyRelease(Qt.Key_PageDown)
            compare(playback.playbackRate, 1.5)
            mouseClick(findChild(editor, "videoEditorTab"))
            compare(playback.playbackRate, 1)
            mouseClick(findChild(editor, "subtitlesEditorTab"))
            compare(playback.playbackRate, 1.5)
        }
    }
}
