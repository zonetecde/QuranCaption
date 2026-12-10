pragma ComponentBehavior: Bound

import QtQuick
import QtTest
import "../../qml/components"
import "../../qml/timeline"

Item {
    id: screen
    width: 550
    height: 110
    property string issue: "lowConfidence"
    property bool reviewed: false

    FontLoader {
        id: hafs
        source: "../../assets/quran/Hafs.ttf"
    }

    TimelineClip {
        id: clip
        theme: AppTheme {}
        kind: "subtitle"
        quranTrack: true
        quranFont: hafs.name
        reviewResolved: screen.reviewed
        clipData: ({id: "q", inUs: 0, outUs: 4000000, reviewIssue: screen.issue,
            content: {kind: "quranFragment", surah: 1, ayah: 1, firstWord: 0, lastWord: 1, corpusVersion: "fixture"},
            words: [{unit: 0, startUs: 0, endUs: 1000000}, {unit: 1, startUs: 1300000, endUs: 4000000}]})
        assetName: "بِسْمِ اللَّهِ"
        store: ({ quranPickerVerse: () => ({words: ["بِسْمِ", "اللَّهِ"]}) })
        compact: false
        selected: false
        selectionIds: []
        height: 44
        editEdge: 0
        offsetUs: 0
        pointerRegion: screen
        pointerBoundaryX: 0
        gutterWidth: 0
        inViewport: true
        pixelsPerSecond: 100
        timelineMedia: null
        sourceDurationUs: 0
        viewportStartUs: 0
        viewportEndUs: 4000000
    }

    TestCase {
        name: "TimelineQuranClip"
        when: windowShown

        /** Restores the pending clip with no pointer over it. @returns {void} */
        function init() {
            screen.issue = "lowConfidence"
            screen.reviewed = false
            mouseMove(screen, 510, 90)
            tryVerify(() => !findChild(clip, "timedWord-0"))
        }

        /** Keeps the Hafs title centered as the timed words fade in and out above it. @returns {void} */
        function test_hoverKeepsTitle() {
            tryCompare(hafs, "status", FontLoader.Ready)
            const title = findChild(clip, "clipTitle")
            verify(title && title.visible && hafs.name.length > 0)
            compare(title.font.family, hafs.name)
            compare(title.horizontalAlignment, Text.AlignHCenter)
            const restingY = title.y, restingHeight = title.height
            compare(restingY + restingHeight / 2, clip.height / 2)
            mouseMove(clip, 120, clip.height / 2)
            const strip = findChild(clip, "clipWordStrip")
            verify(strip && strip.opacity < 1)
            tryCompare(strip, "opacity", 1)
            const word = findChild(clip, "timedWord-1")
            compare(word.font.family, hafs.name)
            compare(word.x, 130)
            verify(title.visible && title.height > 0 && title.y >= strip.y + strip.height)
            compare(title.y, restingY)
            compare(title.height, restingHeight)
            compare(title.text, clip.assetName)
            compare(title.horizontalAlignment, Text.AlignHCenter)
            mouseMove(screen, 510, 90)
            verify(strip.opacity > 0)
            tryCompare(strip, "opacity", 0)
            tryVerify(() => !findChild(clip, "timedWord-0"))
            verify(title.visible)
            compare(title.y, restingY)
            compare(title.height, restingHeight)
        }

        /** @returns {Array<Object>} Each review color that fades when the playhead visits. */
        function test_reviewBand_data() {
            return [{tag: "yellow", issue: "lowConfidence", warning: clip.theme.subtitleStart},
                    {tag: "red", issue: "missingWords", warning: clip.theme.error}]
        }

        /** @param {Object} data The original warning. @returns {void} */
        function test_reviewBand(data) {
            screen.issue = data.issue
            const band = findChild(clip, "reviewHistoryBand")
            verify(band && !band.visible)
            compare(clip.typeColor, data.warning)
            const initialFill = Qt.darker(data.warning, 2.5)
            tryCompare(clip, "color", initialFill)
            tryCompare(clip.border, "color", data.warning)
            const finalFill = Qt.tint(clip.theme.panel, Qt.alpha(clip.theme.timelineSubtitle, 0.4))
            const finalBorder = Qt.tint(clip.theme.panel, Qt.alpha(clip.theme.timelineSubtitle, 0.7))
            screen.reviewed = true
            verify(band.visible && band.height > 0 && band.height <= 6)
            compare(clip.typeColor, clip.theme.timelineSubtitle)
            compare(band.color, data.warning)
            tryVerify(() => !Qt.colorEqual(clip.color, initialFill) && !Qt.colorEqual(clip.color, finalFill)
                && !Qt.colorEqual(clip.border.color, data.warning) && !Qt.colorEqual(clip.border.color, finalBorder))
            tryCompare(clip, "color", finalFill)
            tryCompare(clip.border, "color", finalBorder)
            compare(band.color, data.warning)
            const title = findChild(clip, "clipTitle")
            compare(title.y + title.height / 2, clip.height / 2)
            verify(band.y >= title.y + title.height)
            screen.issue = "missingWords"
            compare(band.color, clip.theme.error)
            compare(clip.typeColor, clip.theme.timelineSubtitle)
            screen.issue = ""
            verify(!band.visible)
        }
    }
}
