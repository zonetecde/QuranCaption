pragma ComponentBehavior: Bound

import QtQuick
import QtTest
import "../../qml/components"
import "../../qml/subtitles"

Item {
    id: screen
    width: 720
    height: 520

    SubtitleWorkspace {
        id: editor
        anchors.fill: parent
        theme: AppTheme {}
        project: ({ id: "words", initialWorkflow: "recitation" })
        positionUs: 0
        subtitle: null
        selectionEditable: false
        shortcutsEnabled: true
        importAvailable: false
        store: ({
            quranChapters: () => [{ id: 1, name: "Chapter" }],
            quranPickerVerse: () => ({ corpusVersion: "fixture", ayahCount: 1,
                words: ["one", "two\u06da", "three", "four\u06e9", "five"] }),
            subtitleFormulas: () => [{ id: "basmala", name: "Basmala" }],
            appendSubtitleContent: () => ""
        })
    }

    TestCase {
        name: "SubtitleWordActions"
        when: windowShown

        /** Restores the initial selection for each input path. */
        function init() {
            screen.width = 720
            tryVerify(() => findChild(editor, "quranWord0").y === findChild(editor, "quranWord4").y)
            editor.shortcutsEnabled = true
            editor.resetDraft()
            editor.forceActiveFocus()
        }

        /** @param {number} first Expected range start. @param {number} last Expected range end. */
        function checkRange(first, last) {
            compare(editor.draft.firstWord, first)
            compare(editor.draft.lastWord, last)
        }

        /** Compares menu activation with keys, including both verse boundaries. */
        function test_commands() {
            keyClick(Qt.Key_I, Qt.ShiftModifier)
            compare(editor.markedStartUs, -1)
            keyClick(Qt.Key_S)
            compare(editor.markedStartUs, editor.positionUs)
            keyClick(Qt.Key_C)
            checkRange(0, 1)
            keyClick(Qt.Key_C)
            checkRange(0, 3)
            keyClick(Qt.Key_R)
            checkRange(3, 3)
            keyClick(Qt.Key_X)
            checkRange(1, 1)
            keyClick(Qt.Key_X)
            checkRange(0, 0)
            keyClick(Qt.Key_V)
            checkRange(0, 4)
            keyClick(Qt.Key_C)
            checkRange(0, 4)
            keyClick(Qt.Key_Down)
            checkRange(0, 3)
            keyClick(Qt.Key_Up)
            checkRange(0, 4)
            editor.shortcutsEnabled = false
            keyClick(Qt.Key_R)
            checkRange(0, 4)
            editor.shortcutsEnabled = true

            const button = findChild(editor, "subtitleActionsButton")
            const menu = findChild(editor, "subtitleActionsMenu")
            mouseClick(button)
            tryCompare(menu, "opened", true)
            compare(menu.itemAt(2).shortcutText, "R")
            compare(menu.itemAt(7).shortcutText, "S")
            verify(menu.itemAt(8).shortcutText.length > 0)
            mouseClick(menu.itemAt(2))
            tryCompare(menu, "visible", false)
            checkRange(4, 4)
            keyClick(Qt.Key_X)
            checkRange(3, 3)
        }

        /** Checks the pointer range after releasing over a different RTL word. */
        function test_dragInBothDirections() {
            const word = index => findChild(editor, "quranWord" + index)
            const center = index => word(index).mapToItem(editor, word(index).width / 2, word(index).height / 2)
            for (const [from, to] of [[1, 4], [3, 0]]) {
                const start = center(from)
                const end = center(to)
                mouseDrag(editor, start.x, start.y, end.x - start.x, end.y - start.y)
                checkRange(Math.min(from, to), Math.max(from, to))
            }
            mouseClick(word(2))
            checkRange(0, 2)
        }

        /** Keeps the original word as the anchor across a wrapped RTL row. */
        function test_dragAcrossRows() {
            screen.width = 270
            const first = findChild(editor, "quranWord0")
            const last = findChild(editor, "quranWord4")
            tryVerify(() => last.y > first.y)
            const start = last.mapToItem(editor, last.width / 2, last.height / 2)
            const end = first.mapToItem(editor, first.width / 2, first.height / 2)
            mouseDrag(editor, start.x, start.y, end.x - start.x, end.y - start.y)
            checkRange(0, 4)
        }

        /** Checks a horizontal touch drag on the same word grid used in the mobile layout. */
        function test_touchRange() {
            const first = findChild(editor, "quranWord1")
            const last = findChild(editor, "quranWord3")
            const start = first.mapToItem(editor, first.width / 2, first.height / 2)
            const end = last.mapToItem(editor, last.width / 2, last.height / 2)
            const touch = touchEvent(editor)
            touch.press(0, editor, start.x, start.y).commit()
            touch.move(0, editor, (start.x + end.x) / 2, start.y).commit()
            touch.move(0, editor, end.x, end.y).commit()
            touch.release(0, editor, end.x, end.y).commit()
            checkRange(1, 3)
        }
    }
}
