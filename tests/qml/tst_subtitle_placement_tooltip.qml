pragma ComponentBehavior: Bound

import QtQuick
import QtTest
import "../../qml/components"
import "../../qml/editor"

Item {
    id: screen
    width: 1380
    height: 700
    property real playheadUs: 3000000

    EditorView {
        id: editor
        anchors.fill: parent
        theme: AppTheme {}
        preview: ({ positionUs: screen.playheadUs, durationUs: 5000000 })
        project: ({ id: "p", initialWorkflow: "recitation", quranTrackId: "q", segmentationMode: "manual",
            tracks: [{id: "q", kind: "subtitle"}],
            clips: [{id: "cue", trackId: "q", inUs: 2000000, outUs: 4000000,
                content: {kind: "quranFragment"}}] })
        store: ({
            trackName: () => "Qur'an",
            subtitleText: () => "one",
            subtitleAppendStart: () => 4000000,
            appendSubtitleContent: () => "",
            previewSubtitleTrack: (start, end) => start < 4000000 && end > 2000000 ? "" : "q",
            quranChapters: () => [{id: 1, name: "Al-Fatihah"}],
            quranPickerVerse: () => ({corpusVersion: "fixture", ayahCount: 1, words: ["one"]})
        })
    }

    TestCase {
        name: "SubtitlePlacementTooltip"
        when: windowShown

        /** Explains an invalid interval and a real overlap when hovering the disabled button. */
        function test_overlapHover() {
            mouseClick(findChild(editor, "subtitlesEditorTab"))
            const button = findChild(editor, "saveSubtitleButton")
            waitForRendering(button)
            const tip = findChild(editor, "subtitlePlacementTooltip")
            verify(tip)
            verify(!button.enabled)
            mouseMove(button, button.width / 2, button.height / 2)
            tryCompare(tip, "visible", true)
            compare(tip.text, qsTrId("editor.subtitle.playheadAfterStart"))
            mouseMove(editor, 5, 5)
            tryCompare(tip, "visible", false)

            screen.playheadUs = 1000000
            mouseClick(findChild(editor, "markSubtitleStartButton"))
            screen.playheadUs = 3000000
            verify(!button.enabled)
            mouseMove(button, button.width / 2, button.height / 2)
            tryCompare(tip, "visible", true)
            compare(tip.text, qsTrId("editor.subtitle.placementOverlapTooltip"))

            screen.playheadUs = 2000000
            tryCompare(button, "enabled", true)
            tryCompare(tip, "visible", false)
        }
    }
}
