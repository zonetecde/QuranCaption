pragma ComponentBehavior: Bound

import QtQuick

QtObject {
    required property var store
    required property var chapters
    required property var verse
    required property var words

    signal ensureSelectionRequested()

    property string corpusVersion: ""
    property int surah: 1
    property int ayah: 1
    property int firstWord: 0
    property int lastWord: 0

    /**
     * Loads a saved range using its original edition.
     * @param {?Object} selection The saved Quran fragment.
     * @returns {boolean} Whether the original word range is available.
     */
    function load(selection) {
        if (selection?.kind !== "quranFragment")
            return false
        const original = store?.quranPickerVerse?.(selection.surah, selection.ayah, selection.corpusVersion)
        if (!original || original.reading !== selection.reading || original.corpusVersion !== selection.corpusVersion
                || selection.firstWord < 0 || selection.firstWord > selection.lastWord
                || selection.lastWord >= original.wordCount)
            return false

        corpusVersion = selection.corpusVersion
        surah = selection.surah
        ayah = selection.ayah
        firstWord = selection.firstWord
        lastWord = selection.lastWord
        ensureSelectionRequested()
        return true
    }

    /**
     * Opens a verse and selects its first or last word.
     * @param {number} chapter The surah number.
     * @param {number} number The verse number.
     * @param {boolean} selectLast Whether to select its final word.
     */
    function setVerse(chapter, number, selectLast) {
        surah = chapter
        ayah = number
        firstWord = selectLast ? Math.max(0, words.length - 1) : 0
        lastWord = firstWord
        ensureSelectionRequested()
    }

    /** Extends the range, moving to the next verse when it reaches the end. */
    function selectNextWord() {
        if (lastWord + 1 < words.length)
            ++lastWord
        else if (ayah < (verse.ayahCount || 0))
            setVerse(surah, ayah + 1, false)
        else if (surah < chapters.length)
            setVerse(surah + 1, 1, false)
    }

    /** Contracts the range, moving the selection back when only one word remains. */
    function selectPreviousWord() {
        if (lastWord > firstWord) {
            --lastWord
        } else if (firstWord > 0) {
            --firstWord
            lastWord = firstWord
        } else if (ayah > 1) {
            setVerse(surah, ayah - 1, true)
        } else if (surah > 1) {
            const previous = store.quranPickerVerse(surah - 1, 1, corpusVersion)
            setVerse(surah - 1, previous.ayahCount, true)
        }
    }

    /** Collapses the range to the word following the saved fragment. */
    function advanceAfterSave() {
        selectNextWord()
        firstWord = lastWord
    }

    /** Selects every word in the current verse. */
    function selectAllWords() {
        firstWord = 0
        lastWord = Math.max(0, words.length - 1)
    }

    /**
     * Selects an inclusive range regardless of the RTL drag direction.
     * @param {number} anchor First word touched.
     * @param {number} end Current word under the pointer.
     */
    function selectRange(anchor, end) {
        firstWord = Math.min(anchor, end)
        lastWord = Math.max(anchor, end)
    }

    /**
     * Moves the endpoint to the next V3 stop sign, falling back to the verse boundary.
     * @param {number} step Search direction, either -1 or 1.
     */
    function moveToStop(step) {
        if (!words.length)
            return
        let end = lastWord + step
        while (end >= 0 && end < words.length && !/[\u06d6-\u06dc\u06e9]/.test(words[end]))
            end += step
        lastWord = Math.max(0, Math.min(end, words.length - 1))
        firstWord = Math.min(firstWord, lastWord)
    }

    /**
     * Updates the range endpoint when a word button is activated.
     * @param {number} index The logical, zero-based word index.
     */
    function selectWord(index) {
        if (index <= firstWord || index === lastWord)
            firstWord = index
        lastWord = index
    }

}
