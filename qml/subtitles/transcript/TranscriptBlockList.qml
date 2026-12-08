pragma ComponentBehavior: Bound

import QtQuick
import QtQuick.Controls
import QtQuick.Layouts

ScrollView {
    id: transcriptScroll

    required property var blocks
    required property var store
    required property var theme
    required property string quranFont

    signal replaceRequested(int index, var block)
    signal fieldFocusChanged(Item field, bool focused)
    signal submitRequested()
    signal passageRequested(int index)
    signal removeRequested(int index)

    /**
     * Focuses the editable text of a block if its editor exists.
     * @param {number} index The draft position.
     */
    function focusBlock(index) {
        const editor = blockEditors.itemAt(index) as TranscriptBlockEditor
        editor?.focusText()
    }

    Layout.fillWidth: true
    Layout.fillHeight: true
    contentWidth: availableWidth
    clip: true

    ColumnLayout {
        width: transcriptScroll.availableWidth
        spacing: 6

        Repeater {
            id: blockEditors
            model: transcriptScroll.blocks.length

            delegate: TranscriptBlockEditor {
                block: transcriptScroll.blocks[index]
                theme: transcriptScroll.theme
                store: transcriptScroll.store
                quranFont: transcriptScroll.quranFont
                onReplaceRequested: block => transcriptScroll.replaceRequested(index, block)
                onFieldFocusChanged: (field, focused) => transcriptScroll.fieldFocusChanged(field, focused)
                onSubmitRequested: transcriptScroll.submitRequested()
                onPassageRequested: transcriptScroll.passageRequested(index)
                onRemoveRequested: transcriptScroll.removeRequested(index)
            }
        }
    }
}
