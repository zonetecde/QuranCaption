pragma ComponentBehavior: Bound

import QtQuick
import QtQuick.Controls
import QtQuick.Layouts

Item {
    id: composer
    objectName: "transcriptComposer"

    required property var store
    required property var theme
    property string quranFont
    readonly property bool inputActive: visible && (Boolean(focusedField) || passage.visible)
    readonly property var content: {
        const populated = blocks.filter(block => block.kind === "quranFragment" || block.text.trim())
        return populated.length ? {kind: "structuredTranscript", blocks: populated} : null
    }
    property var blocks: [{kind: "freeText", text: ""}]
    property Item focusedField: null

    signal submitRequested()

    /**
     * Opens a saved cue with editable text before and after each anchor.
     * @param {?Object} content The saved subtitle payload or an empty draft.
     */
    function load(content) {
        passage.close()
        const original = content?.kind === "structuredTranscript" ? content.blocks : content ? [content] : []
        const draft = []
        let text = ""
        for (const block of original) {
            if (block.kind === "freeText") {
                text += block.text
            } else if (block.kind === "quotation" || block.kind === "quranFragment") {
                draft.push({kind: "freeText", text}, block)
                text = ""
            }
        }
        blocks = draft.concat({kind: "freeText", text})
    }

    /** Opens a fresh transcript and discards any unconfirmed passage. */
    function clear() {
        load(null)
    }

    /**
     * Updates one block without recreating the editor for each keystroke.
     * @param {number} index The draft position.
     * @param {Object} block The revised block.
     */
    function replaceBlock(index, block) {
        const next = blocks.slice()
        next[index] = block
        blocks = next
    }

    /**
     * Inserts a typed anchor followed by another editable text field.
     * @param {Object} block The quotation or Quran reference to add.
     */
    function appendAnchor(block) {
        blocks = blocks.concat(block, {kind: "freeText", text: ""})
        const editor = blockEditors.itemAt(blocks.length - (block.kind === "quotation" ? 2 : 1)) as BlockEditor
        editor?.focusText()
    }

    /**
     * Removes an anchor and joins the editable text on either side.
     * @param {number} index The position of the anchor to remove.
     */
    function removeAnchor(index) {
        const next = blocks.slice()
        next.splice(index - 1, 3, {kind: "freeText", text: next[index - 1].text + next[index + 1].text})
        blocks = next
    }

    /**
     * Opens the passage selector for insertion or editing.
     * @param {number} index The existing anchor position, or -1 to insert.
     */
    function choosePassage(index) {
        passage.blockIndex = index
        passage.open()
    }

    implicitWidth: controls.implicitWidth
    implicitHeight: controls.implicitHeight

    ColumnLayout {
        id: controls
        anchors.fill: parent
        spacing: 6

        Flow {
            Layout.fillWidth: true
            spacing: 6

            Button {
                objectName: "transcriptAddPassage"
                text: qsTrId("editor.subtitle.addPassage")
                onClicked: composer.choosePassage(-1)
            }

            Button {
                objectName: "transcriptAddQuotation"
                text: qsTrId("editor.subtitle.addQuotation")
                onClicked: composer.appendAnchor({kind: "quotation", text: ""})
            }
        }

        ScrollView {
            id: transcriptScroll
            Layout.fillWidth: true
            Layout.fillHeight: true
            contentWidth: availableWidth
            clip: true

            ColumnLayout {
                width: transcriptScroll.availableWidth
                spacing: 6

                Repeater {
                    id: blockEditors
                    model: composer.blocks.length

                    delegate: BlockEditor {}
                }
            }
        }
    }

    component BlockEditor: RowLayout {
        id: blockEditor
        required property int index
        readonly property var block: composer.blocks[index]
        readonly property bool quotation: block?.kind === "quotation"
        readonly property bool quran: block?.kind === "quranFragment"

        /** Focuses the editable text for this block after insertion. */
        function focusText() {
            blockInput.forceActiveFocus()
        }

        Layout.fillWidth: true

        TextArea {
            id: blockInput
            objectName: "transcriptText" + blockEditor.index
            Layout.fillWidth: true
            Layout.minimumHeight: 44
            visible: !blockEditor.quran
            text: blockEditor.block?.text || ""
            placeholderText: blockEditor.quotation ? qsTrId("editor.subtitle.quotation")
                : qsTrId("editor.subtitle.text")
            Accessible.name: placeholderText
            color: composer.theme.text
            textFormat: TextEdit.PlainText
            wrapMode: TextEdit.Wrap
            selectByMouse: true
            background: Rectangle {
                radius: 4
                color: composer.theme.surface
                border.color: blockInput.activeFocus || blockEditor.quotation
                    ? composer.theme.accent : composer.theme.line
            }
            onTextChanged: {
                const block = blockEditor.block
                if (block && !blockEditor.quran && text !== block.text)
                    composer.replaceBlock(blockEditor.index, {kind: block.kind, text})
            }
            onActiveFocusChanged: {
                if (activeFocus)
                    composer.focusedField = this
                else if (composer.focusedField === this)
                    composer.focusedField = null
            }
            Keys.onPressed: event => {
                if ((event.key === Qt.Key_Return || event.key === Qt.Key_Enter)
                        && event.modifiers === Qt.NoModifier && !inputMethodComposing) {
                    event.accepted = true
                    if (!event.isAutoRepeat)
                        composer.submitRequested()
                }
            }
        }

        Button {
            objectName: "transcriptEditPassage" + blockEditor.index
            Layout.fillWidth: true
            visible: blockEditor.quran
            text: visible ? composer.store.subtitleText(blockEditor.block)
                || qsTrId("editor.subtitle.unavailable") : ""
            Accessible.name: qsTrId("editor.subtitle.selectPassage")
            font.family: composer.quranFont
            onClicked: composer.choosePassage(blockEditor.index)
        }

        Button {
            objectName: "transcriptRemove" + blockEditor.index
            visible: blockEditor.quotation || blockEditor.quran
            text: qsTrId("editor.subtitle.removeBlock")
            onClicked: composer.removeAnchor(blockEditor.index)
        }
    }

    Dialog {
        id: passage
        objectName: "transcriptPassageDialog"
        property int blockIndex: -1
        readonly property bool pickerShortcuts: opened && !passagePicker.inputActive

        parent: Overlay.overlay
        anchors.centerIn: parent
        width: Math.min(640, (parent?.width || 320) - 24)
        height: Math.min(420, (parent?.height || 420) - 24)
        title: qsTrId("editor.subtitle.selectPassage")
        modal: true
        closePolicy: Popup.CloseOnEscape
        onOpened: {
            if (!passagePicker.load(composer.blocks[blockIndex] || null)) {
                passagePicker.corpusVersion = ""
                passagePicker.setVerse(1, 1, false)
                passagePicker.selectAllWords()
            }
            passagePicker.forceActiveFocus()
        }
        onAccepted: {
            if (!passagePicker.content)
                return
            if (blockIndex < 0)
                composer.appendAnchor(passagePicker.content)
            else
                composer.replaceBlock(blockIndex, passagePicker.content)
        }

        Shortcut {
            sequence: "Up"
            enabled: passage.pickerShortcuts
            onActivated: passagePicker.selectNextWord()
        }

        Shortcut {
            sequence: "Down"
            enabled: passage.pickerShortcuts
            onActivated: passagePicker.selectPreviousWord()
        }

        Shortcut {
            sequences: ["Return", "Enter"]
            enabled: passage.pickerShortcuts && Boolean(passagePicker.content)
            autoRepeat: false
            onActivated: passage.accept()
        }

        contentItem: ColumnLayout {
            QuranWordPicker {
                id: passagePicker
                Layout.fillWidth: true
                Layout.fillHeight: true
                store: composer.store
                theme: composer.theme
                quranFont: composer.quranFont
            }

            Flow {
                Layout.fillWidth: true
                spacing: 6

                Button {
                    objectName: "transcriptWholeVerse"
                    text: qsTrId("editor.subtitle.wholeVerse")
                    onClicked: passagePicker.selectAllWords()
                }
                Button {
                    objectName: "transcriptApplyPassage"
                    text: qsTrId("editor.subtitle.usePassage")
                    enabled: Boolean(passagePicker.content)
                    onClicked: passage.accept()
                }
                Button {
                    text: qsTrId("common.cancel")
                    onClicked: passage.reject()
                }
            }
        }
    }
}
