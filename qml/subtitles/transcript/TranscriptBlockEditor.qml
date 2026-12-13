pragma ComponentBehavior: Bound

import QtQuick
import "../../components"
import QtQuick.Controls
import QtQuick.Layouts

RowLayout {
    id: blockEditor

    required property var block
    required property var theme
    required property var store
    required property string quranFont

    signal replaceRequested(var block)
    signal fieldFocusChanged(Item field, bool focused)
    signal submitRequested()
    signal passageRequested()
    signal removeRequested()

    required property int index
    readonly property bool quotation: block?.kind === "quotation"
    readonly property bool quran: block?.kind === "quranFragment"

    /** Focuses the editable text for this block after insertion. */
    function focusText() {
        blockInput.forceActiveFocus()
    }

    Layout.fillWidth: true

    AppTextArea {
        id: blockInput
        objectName: "transcriptText" + blockEditor.index
        Layout.fillWidth: true
        Layout.minimumHeight: 44
        visible: !blockEditor.quran
        text: blockEditor.block?.text || ""
        placeholderText: blockEditor.quotation ? qsTrId("editor.subtitle.quotation")
            : qsTrId("editor.subtitle.text")
        Accessible.name: placeholderText
        color: blockEditor.theme.text
        padding: 8
        textFormat: TextEdit.PlainText
        wrapMode: TextEdit.Wrap
        selectByMouse: true
        background: Rectangle {
            radius: 6
            color: blockEditor.theme.panel
            border.color: blockInput.activeFocus || blockEditor.quotation
                ? blockEditor.theme.accent : blockEditor.theme.line
        }
        onTextChanged: {
            const block = blockEditor.block
            if (block && !blockEditor.quran && text !== block.text)
                blockEditor.replaceRequested({kind: block.kind, text})
        }
        onActiveFocusChanged: blockEditor.fieldFocusChanged(this, activeFocus)
        Keys.onPressed: event => {
            if ((event.key === Qt.Key_Return || event.key === Qt.Key_Enter)
                    && event.modifiers === Qt.NoModifier && !inputMethodComposing) {
                event.accepted = true
                if (!event.isAutoRepeat)
                    blockEditor.submitRequested()
            }
        }
    }

    AppButton {
        objectName: "transcriptEditPassage" + blockEditor.index
        Layout.fillWidth: true
        visible: blockEditor.quran
        text: visible ? blockEditor.store.subtitleText(blockEditor.block)
            || qsTrId("editor.subtitle.unavailable") : ""
        Accessible.name: qsTrId("editor.subtitle.selectPassage")
        font.family: blockEditor.quranFont
        onClicked: blockEditor.passageRequested()
    }

    AppButton {
        objectName: "transcriptRemove" + blockEditor.index
        visible: blockEditor.quotation || blockEditor.quran
        text: qsTrId("editor.subtitle.removeBlock")
        onClicked: blockEditor.removeRequested()
    }
}
