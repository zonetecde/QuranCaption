pragma ComponentBehavior: Bound

import QtQuick
import QtQuick.Controls
import "../components"
import "recitation"

EditorMenu {
    id: popup
    required property WordSelection selection
    required property bool keyboardActive
    required property Button markButton
    required property Button submitButton
    required property Button editButton
    required property Button cancelButton
    required property string markKey
    required property string submitKey

    showShortcuts: true
    closePolicy: Popup.CloseOnEscape | Popup.CloseOnPressOutsideParent

    component WordCommand: EditorMenu.Command {
        id: command
        required property string key
        enabled: popup.selection.words.length > 0
        shortcutText: binding.nativeText
        Shortcut {
            id: binding
            sequence: command.key
            enabled: popup.keyboardActive && command.enabled
            onActivated: command.triggered()
        }
    }

    WordCommand {
        text: qsTrId("editor.words.next")
        key: "Up"
        onTriggered: popup.selection.selectNextWord()
    }
    WordCommand {
        text: qsTrId("editor.words.previous")
        key: "Down"
        onTriggered: popup.selection.selectPreviousWord()
    }
    WordCommand {
        text: qsTrId("editor.words.keepLast")
        key: "R"
        onTriggered: popup.selection.firstWord = popup.selection.lastWord
    }
    WordCommand {
        text: qsTrId("editor.words.wholeVerse")
        key: "V"
        onTriggered: popup.selection.selectAllWords()
    }
    WordCommand {
        text: qsTrId("editor.words.nextStop")
        key: "C"
        onTriggered: popup.selection.moveToStop(1)
    }
    WordCommand {
        text: qsTrId("editor.words.previousStop")
        key: "X"
        onTriggered: popup.selection.moveToStop(-1)
    }
    MenuSeparator {}
    EditorMenu.Command {
        text: qsTrId("editor.subtitle.markNextStart")
        shortcutText: popup.markKey
        enabled: popup.markButton.enabled
        onTriggered: popup.markButton.clicked()
    }
    EditorMenu.Command {
        text: popup.submitButton.text
        shortcutText: popup.submitKey
        enabled: popup.submitButton.enabled
        onTriggered: popup.submitButton.clicked()
    }
    EditorMenu.Command {
        text: popup.editButton.text
        enabled: popup.editButton.visible && popup.editButton.enabled
        onTriggered: popup.editButton.clicked()
    }
    EditorMenu.Command {
        text: popup.cancelButton.text
        enabled: popup.cancelButton.visible
        onTriggered: popup.cancelButton.clicked()
    }
}
