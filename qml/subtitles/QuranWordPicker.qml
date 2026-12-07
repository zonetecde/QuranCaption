pragma ComponentBehavior: Bound

import QtQuick
import QtQuick.Controls
import QtQuick.Layouts
import "../components"

ColumnLayout {
    id: picker

    required property var store
    required property var theme
    property string quranFont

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
    readonly property bool inputActive: visible && (chapterPicker.popup.visible || chapterPicker.activeFocus
        || versePicker.activeFocus)

    property string corpusVersion: ""
    property int surah: 1
    property int ayah: 1
    property int firstWord: 0
    property int lastWord: 0

    spacing: 8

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
        Qt.callLater(ensureSelectionVisible)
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
        Qt.callLater(ensureSelectionVisible)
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
     * Updates the range endpoint when a word button is activated.
     * @param {number} index The logical, zero-based word index.
     */
    function selectWord(index) {
        if (index <= firstWord || index === lastWord)
            firstWord = index
        lastWord = index
        forceActiveFocus(Qt.OtherFocusReason)
    }

    /** Scrolls the logical end of the range into view after the word layout updates. */
    function ensureSelectionVisible() {
        wordFlow.forceLayout()
        const word = wordRepeater.itemAt(lastWord)
        if (!word)
            return
        if (word.y < wordsView.contentY)
            wordsView.contentY = word.y
        else if (word.y + word.height > wordsView.contentY + wordsView.height)
            wordsView.contentY = Math.min(word.y, word.y + word.height - wordsView.height)
    }

    onLastWordChanged: Qt.callLater(ensureSelectionVisible)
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

    GridLayout {
        Layout.fillWidth: true
        columns: picker.width < 330 ? 2 : 4

        Label {
            text: qsTrId("editor.subtitle.surah")
            color: picker.theme.muted
        }

        ComboBox {
            id: chapterPicker
            objectName: "quranSurah"
            Layout.fillWidth: true
            Layout.minimumWidth: 0
            Accessible.name: qsTrId("editor.subtitle.surah")
            model: picker.chapters
            textRole: "name"
            valueRole: "id"
            currentIndex: picker.surah - 1

            popup: Popup {
                y: chapterPicker.height
                width: chapterPicker.width
                height: visible ? Math.min(contentItem.implicitHeight, 240,
                    Math.max(chapterPicker.height,
                        chapterPicker.Window.height - chapterPicker.mapToItem(null, 0, y).y - bottomMargin)) : 0
                margins: 6
                padding: 0

                contentItem: ListView {
                    clip: true
                    implicitHeight: contentHeight
                    model: chapterPicker.delegateModel
                    currentIndex: chapterPicker.highlightedIndex
                    highlightMoveDuration: 0

                    ScrollBar.vertical: ScrollBar {
                        policy: size < 1 ? ScrollBar.AlwaysOn : ScrollBar.AlwaysOff
                    }
                }

                background: Rectangle {
                    color: chapterPicker.palette.window
                    border.color: chapterPicker.palette.mid
                }
            }

            onActivated: {
                if (picker.surah !== currentValue)
                    picker.setVerse(currentValue, 1, false)
                picker.forceActiveFocus(Qt.OtherFocusReason)
            }
        }

        Label {
            text: qsTrId("editor.subtitle.ayah")
            color: picker.theme.muted
        }

        SpinBox {
            id: versePicker
            objectName: "quranAyah"
            Layout.preferredWidth: 108
            Accessible.name: qsTrId("editor.subtitle.ayah")
            editable: true
            from: 1
            to: Math.max(1, picker.verse.ayahCount || 1)
            value: picker.ayah
            onValueModified: {
                picker.setVerse(picker.surah, value, false)
                picker.forceActiveFocus(Qt.OtherFocusReason)
            }
        }
    }

    Flickable {
        id: wordsView
        Layout.fillWidth: true
        Layout.fillHeight: true
        Layout.minimumHeight: 52
        clip: true
        boundsBehavior: Flickable.StopAtBounds
        flickableDirection: Flickable.VerticalFlick
        contentWidth: width
        contentHeight: wordFlow.height

        ScrollBar.vertical: ScrollBar {}

        Flow {
            id: wordFlow
            width: Math.max(0, wordsView.width - 12)
            height: implicitHeight
            spacing: 4
            layoutDirection: Qt.RightToLeft

            Repeater {
                id: wordRepeater
                model: picker.words

                delegate: Button {
                    id: word
                    required property int index
                    required property string modelData
                    readonly property bool selected: index >= picker.firstWord && index <= picker.lastWord

                    objectName: "quranWord" + index
                    width: Math.min(implicitWidth, wordFlow.width)
                    text: modelData
                    padding: 8
                    focusPolicy: Qt.NoFocus
                    onClicked: picker.selectWord(index)

                    contentItem: Label {
                        text: word.text
                        textFormat: Text.PlainText
                        horizontalAlignment: Text.AlignHCenter
                        verticalAlignment: Text.AlignVCenter
                        wrapMode: Text.Wrap
                        font.family: picker.quranFont
                        font.pixelSize: 26
                        color: word.selected ? picker.theme.accentText : picker.theme.text
                    }

                    background: Rectangle {
                        radius: 5
                        color: word.selected ? picker.theme.accent : word.hovered ? picker.theme.elevated : "transparent"
                        border.color: word.selected ? picker.theme.accent : picker.theme.line
                    }
                }
            }
        }
    }
}
