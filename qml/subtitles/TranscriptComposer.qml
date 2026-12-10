pragma ComponentBehavior: Bound

import QtQuick
import "../components"
import QtQuick.Controls
import QtQuick.Layouts
import "transcript"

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
        blockList.focusBlock(blocks.length - (block.kind === "quotation" ? 2 : 1))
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

            AppButton {
                objectName: "transcriptAddPassage"
                text: qsTrId("editor.subtitle.addPassage")
                onClicked: composer.choosePassage(-1)
            }

            AppButton {
                objectName: "transcriptAddQuotation"
                text: qsTrId("editor.subtitle.addQuotation")
                onClicked: composer.appendAnchor({kind: "quotation", text: ""})
            }
        }

        TranscriptBlockList {
            id: blockList
            blocks: composer.blocks
            theme: composer.theme
            store: composer.store
            quranFont: composer.quranFont
            onReplaceRequested: (index, block) => composer.replaceBlock(index, block)
            onFieldFocusChanged: (field, focused) => {
                if (focused)
                    composer.focusedField = field
                else if (composer.focusedField === field)
                    composer.focusedField = null
            }
            onSubmitRequested: composer.submitRequested()
            onPassageRequested: index => composer.choosePassage(index)
            onRemoveRequested: index => composer.removeAnchor(index)
        }
    }

    PassageDialog {
        id: passage
        store: composer.store
        theme: composer.theme
        quranFont: composer.quranFont
        originalBlock: composer.blocks[blockIndex] || null
        onPassageSelected: (blockIndex, content) => {
            if (blockIndex < 0)
                composer.appendAnchor(content)
            else
                composer.replaceBlock(blockIndex, content)
        }
    }
}
