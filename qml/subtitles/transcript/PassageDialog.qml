pragma ComponentBehavior: Bound

import QtQuick
import "../../components"
import QtQuick.Controls
import QtQuick.Layouts
import ".."

AppDialog {
    id: passage

    required property var store
    required property var theme
    required property string quranFont
    required property var originalBlock

    signal passageSelected(int blockIndex, var content)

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
        if (!passagePicker.load(passage.originalBlock)) {
            passagePicker.corpusVersion = ""
            passagePicker.setVerse(1, 1, false)
            passagePicker.selectAllWords()
        }
        passagePicker.forceActiveFocus()
    }
    onAccepted: {
        if (passagePicker.content)
            passageSelected(blockIndex, passagePicker.content)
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
            store: passage.store
            theme: passage.theme
            quranFont: passage.quranFont
        }

        Flow {
            Layout.fillWidth: true
            spacing: 6

            AppButton {
                objectName: "transcriptWholeVerse"
                text: qsTrId("editor.subtitle.wholeVerse")
                onClicked: passagePicker.selectAllWords()
            }
            AppButton {
                objectName: "transcriptApplyPassage"
                highlighted: true
                text: qsTrId("editor.subtitle.usePassage")
                enabled: Boolean(passagePicker.content)
                onClicked: passage.accept()
            }
            AppButton {
                text: qsTrId("common.cancel")
                onClicked: passage.reject()
            }
        }
    }
}
