pragma ComponentBehavior: Bound

import QtQuick
import QtQuick.Controls
import QtQuick.Layouts
import "../components"

AppDialog {
    id: dialog
    objectName: "subtitleTranslationDialog"

    required property var store
    required property var theme
    property var cue: null
    readonly property var translations: Array.from(cue?.translations || []).filter(entry => entry.kind === "freeText")
    readonly property bool adding: languagePicker.currentValue === ""
    readonly property string language: adding ? languageInput.text.trim().toLowerCase() : languagePicker.currentValue || ""
    readonly property bool duplicate: adding && translations.some(entry => entry.language.toLowerCase() === language)
    readonly property bool changed: translationText.text !== (translations[languagePicker.currentIndex]?.text || "")

    parent: Overlay.overlay
    anchors.centerIn: parent
    width: Math.min(420, (parent?.width || 320) - 24)
    title: qsTrId("editor.subtitle.translation")
    modal: true
    closePolicy: Popup.CloseOnEscape
    onOpened: translationText.forceActiveFocus()
    onDuplicateChanged: {
        if (duplicate && visible)
            duplicateToast.show(qsTrId("editor.subtitle.translationExists"))
        else
            duplicateToast.close()
    }
    onClosed: duplicateToast.close()

    Toast {
        id: duplicateToast
        objectName: "duplicateTranslationToast"
        parent: Overlay.overlay
        theme: dialog.theme
        accentColor: dialog.theme.error
    }

    /**
     * Opens the translation editor for the selected subtitle.
     * @param {Object} subtitle The selected subtitle and its saved translations.
     */
    function openFor(subtitle) {
        cue = subtitle
        languagePicker.currentIndex = 0
        loadLanguage()
        open()
    }

    /** Reads the selected language without disturbing unrelated translations. */
    function loadLanguage() {
        languageInput.text = translations.length ? "" : "en"
        translationText.text = translations[languagePicker.currentIndex]?.text || ""
    }

    contentItem: ColumnLayout {
        spacing: 8

        AppComboBox {
            theme: dialog.theme
            id: languagePicker
            objectName: "subtitleTranslationChoice"
            visible: dialog.translations.length > 0
            enabled: !dialog.changed || dialog.duplicate
            Layout.fillWidth: true
            textRole: "label"
            valueRole: "language"
            model: dialog.translations.map(entry => ({label: entry.language, language: entry.language}))
                .concat({label: qsTrId("editor.subtitle.addTranslation"), language: ""})
            palette.highlightedText: dialog.theme.text
            onActivated: dialog.loadLanguage()
        }

        AppTextField {
            id: languageInput
            objectName: "subtitleTranslationLanguage"
            visible: dialog.adding
            Layout.fillWidth: true
            placeholderText: qsTrId("editor.subtitle.languageTag")
            Accessible.name: placeholderText
            validator: RegularExpressionValidator { regularExpression: /^[A-Za-z]{1,8}(?:-[A-Za-z0-9]{1,8})*$/ }
        }

        AppTextArea {
            id: translationText
            objectName: "subtitleTranslationText"
            Layout.fillWidth: true
            Layout.minimumHeight: 105
            placeholderText: qsTrId("editor.subtitle.translationText")
            Accessible.name: placeholderText
            textFormat: TextEdit.PlainText
            wrapMode: TextEdit.Wrap
            selectByMouse: true
        }

        Flow {
            Layout.fillWidth: true
            spacing: 6

            AppButton {
                objectName: "saveSubtitleTranslationButton"
                highlighted: true
                text: qsTrId("editor.subtitle.saveTranslation")
                enabled: dialog.changed && !dialog.duplicate && (!dialog.adding || languageInput.acceptableInput)
                    && translationText.text.trim().length > 0
                onClicked: {
                    if (dialog.store.setSubtitleTranslation(dialog.cue.id, dialog.language, translationText.text))
                        dialog.close()
                }
            }
            AppButton {
                objectName: "removeSubtitleTranslationButton"
                visible: !dialog.adding
                text: qsTrId("editor.subtitle.removeTranslation")
                onClicked: {
                    if (dialog.store.setSubtitleTranslation(dialog.cue.id, dialog.language, ""))
                        dialog.close()
                }
            }
            AppButton {
                text: qsTrId("common.cancel")
                onClicked: dialog.close()
            }
        }
    }
}
