pragma ComponentBehavior: Bound

import QtQuick
import QtTest
import "../../qml/components"
import "../../qml/subtitles/recitation"

Item {
    width: 540
    height: 360
    VerseSelector {
        id: selector
        width: parent.width
        theme: AppTheme {}
        surah: 2
        ayah: 7
        ayahCount: 20
        chapters: [{ id: 1, name: "Al-Fatihah" }, { id: 2, name: "Al-Baqarah" },
            { id: 3, name: "Ali 'Imran" }, { id: 114, name: "An-Nas" }]
        onVerseRequested: (chapter, number) => { surah = chapter; ayah = number }
    }

    TestCase {
        name: "SurahPicker"
        when: windowShown

        /** Filters by normalized name or number, commits by key or pointer, and dismisses without editing. */
        function test_searchAndSelect() {
            const picker = findChild(selector, "quranSurah")
            const search = findChild(picker, "quranSurahSearch")
            const results = findChild(picker, "quranSurahResults")
            compare(picker.text, "2. Al-Baqarah")
            mouseClick(picker)
            tryVerify(() => search.activeFocus)
            compare(search.text, "")
            compare(results.count, 4)
            keyClick(Qt.Key_Z)
            compare(results.count, 0)
            keyClick(Qt.Key_Return)
            compare(selector.ayah, 7)
            keyClick(Qt.Key_Escape)
            tryCompare(picker, "searching", false)
            compare(selector.surah, 2)

            mouseClick(picker)
            tryVerify(() => search.activeFocus)
            keyClick(Qt.Key_1)
            keyClick(Qt.Key_Down)
            keyClick(Qt.Key_Return)
            tryCompare(selector, "surah", 114)
            compare(selector.ayah, 1)
            compare(picker.text, "114. An-Nas")

            mouseClick(picker)
            tryVerify(() => search.activeFocus)
            for (const letter of "aliimran")
                keyClick(letter)
            tryCompare(results, "count", 1)
            mouseClick(results.itemAtIndex(0))
            tryCompare(selector, "surah", 3)
            compare(picker.text, "3. Ali 'Imran")
        }
    }
}
