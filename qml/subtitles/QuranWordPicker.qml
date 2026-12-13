pragma ComponentBehavior: Bound

import QtQuick
import QtQuick.Controls
import QtQuick.Layouts
import "../components"
import "recitation"

GridLayout {
    id: picker

    required property var store
    required property var theme
    property string quranFont
    property bool showTranslation: true
    property bool showTransliteration: false
    property bool phoneCaptions: false
    property bool editing: false
    property GridLayout verseDock
    readonly property alias previewSlot: previewSlot

    readonly property var chapters: visible ? Array.from(store?.quranChapters?.() || []) : []
    readonly property var verse: visible ? store?.quranPickerVerse?.(surah, ayah, corpusVersion) || ({}) : ({})
    readonly property var words: Array.from(verse.words || [])
    readonly property bool unavailable: visible && words.length === 0
    readonly property var content: words.length > lastWord && verse.corpusVersion ? ({
        kind: "quranFragment",
        reading: verse.reading,
        corpusVersion: verse.corpusVersion,
        surah,
        ayah,
        firstWord,
        lastWord
    }) : null
    readonly property bool inputActive: visible && verseSelector.inputActive

    property alias corpusVersion: selection.corpusVersion
    property alias surah: selection.surah
    property alias ayah: selection.ayah
    property alias firstWord: selection.firstWord
    property alias lastWord: selection.lastWord
    readonly property alias wordSelection: selection
    columns: 1
    rowSpacing: phoneCaptions ? 4 : 8

    /**
     * Loads a saved range using its original edition.
     * @param {?Object} fragment The saved Quran fragment.
     * @returns {boolean} Whether the original word range is available.
     */
    function load(fragment) {
        return selection.load(fragment)
    }

    /**
     * Opens a verse and selects its first or last word.
     * @param {number} chapter The surah number.
     * @param {number} number The verse number.
     * @param {boolean} selectLast Whether to select its final word.
     */
    function setVerse(chapter, number, selectLast) {
        selection.setVerse(chapter, number, selectLast)
    }

    /** Extends the range or moves to the next verse. */
    readonly property var selectNextWord: selection.selectNextWord
    /** Contracts the range or moves to the preceding word. */
    readonly property var selectPreviousWord: selection.selectPreviousWord
    readonly property var advanceAfterSave: selection.advanceAfterSave
    readonly property var selectAllWords: selection.selectAllWords
    /**
     * Updates the range endpoint and moves focus back to the picker.
     * @param {number} index The logical, zero-based word index.
     */
    function selectWord(index) {
        selection.selectWord(index)
        forceActiveFocus(Qt.OtherFocusReason)
    }
    onLastWordChanged: Qt.callLater(wordGrid.ensureSelectionVisible)
    onUnavailableChanged: Qt.callLater(reportUnavailable)
    /** Reports missing text after the surah and ayah bindings have settled. */
    function reportUnavailable() {
        if (unavailable)
            unavailableToast.show(qsTrId("editor.subtitle.unavailable"))
        else
            unavailableToast.close()
    }

    Toast {
        id: unavailableToast
        objectName: "quranUnavailableToast"
        parent: Overlay.overlay
        theme: picker.theme
        accentColor: picker.theme.error
    }

    WordSelection {
        id: selection
        store: picker.store
        chapters: picker.chapters
        verse: picker.verse
        words: picker.words
        onEnsureSelectionRequested: Qt.callLater(wordGrid.ensureSelectionVisible)
    }

    VerseSelector {
        id: verseSelector
        parent: picker.verseDock ?? picker
        Layout.row: 0
        Layout.column: picker.verseDock ? 1 : 0
        Layout.alignment: picker.verseDock ? Qt.AlignRight | Qt.AlignVCenter : Qt.AlignLeft
        theme: picker.theme
        chapters: picker.chapters
        surah: picker.surah
        ayah: picker.ayah
        ayahCount: Math.max(1, picker.verse.ayahCount || 1)
        phoneCaptions: picker.phoneCaptions
        inlineControls: Boolean(picker.verseDock)
        onVerseRequested: (chapter, number) => picker.setVerse(chapter, number, false)
        onFocusRequested: picker.forceActiveFocus(Qt.OtherFocusReason)
    }
    RowLayout {
        Layout.row: 1
        Layout.column: 0
        Layout.fillWidth: true
        Layout.fillHeight: true
        WordGrid {
            id: wordGrid
            theme: picker.theme
            editing: picker.editing
            words: picker.words
            annotations: picker.verse.annotations ?? []
            showTranslation: picker.showTranslation
            showTransliteration: picker.showTransliteration
            quranFont: picker.quranFont
            firstWord: picker.firstWord
            lastWord: picker.lastWord
            phoneCaptions: picker.phoneCaptions
            onWordSelected: index => picker.selectWord(index)
            onRangeSelected: (anchor, end) => {
                selection.selectRange(anchor, end)
                picker.forceActiveFocus(Qt.OtherFocusReason)
            }
        }
        Item {
            id: previewSlot
            visible: picker.phoneCaptions
            Layout.preferredWidth: 76
            Layout.fillHeight: true
        }
    }
}
