pragma ComponentBehavior: Bound

import QtQuick
import QtQuick.Controls
import QtQuick.Layouts
import "../components"

Flow {
    id: actions
    required property SubtitleDraft draftState
    required property var theme
    required property var words
    required property var subtitle
    required property bool selectionEditable
    required property bool importAvailable
    required property bool keyboardActive
    property bool phoneCaptions: false
    required property GridLayout submitDock
    readonly property bool menuVisible: presets.visible || actionMenu.visible
    signal importRequested()
    Shortcut {
        id: submitShortcut
        sequences: ["Return", "Enter"]
        enabled: actions.keyboardActive && actions.draftState.canSave
        autoRepeat: false
        onActivated: actions.draftState.submit(actions.draftState.draft)
    }
    Shortcut {
        id: markStartShortcut
        sequence: "S"
        enabled: actions.keyboardActive && !actions.draftState.editing
        autoRepeat: false
        onActivated: markStart.clicked()
    }

    Layout.fillWidth: true
    Layout.alignment: Qt.AlignTop
    Layout.minimumWidth: !phoneCaptions && submitDock.columns === 3
        ? presetButton.implicitWidth + actionButton.implicitWidth + markStart.implicitWidth + 2 * spacing : 0
    Layout.row: 0
    Layout.column: 0
    spacing: phoneCaptions ? 2 : 6

    component CaptionAction: AppButton {
        horizontalPadding: 8
        implicitHeight: actions.phoneCaptions ? 48 : Math.max(implicitBackgroundHeight + topInset + bottomInset,
            implicitContentHeight + topPadding + bottomPadding)
        implicitWidth: actions.phoneCaptions ? Math.max(48, implicitContentWidth + leftPadding + rightPadding)
            : Math.max(implicitBackgroundWidth + leftInset + rightInset, implicitContentWidth + leftPadding + rightPadding)
        flat: actions.phoneCaptions
    }

    CaptionAction {
        id: presetButton
        objectName: "subtitlePresetButton"
        visible: actions.draftState.recitation
        text: qsTrId("editor.subtitle.presets")
        onClicked: presets.visible ? presets.close() : presets.open()

        EditorMenu {
            id: presets
            y: presetButton.height
            theme: actions.theme
            showShortcuts: true
            closePolicy: Popup.CloseOnEscape | Popup.CloseOnPressOutsideParent

            Instantiator {
                model: actions.draftState.recitation ? actions.draftState.store.subtitleFormulas?.() || [] : []
                delegate: EditorMenu.Command {
                    required property var modelData
                    id: preset
                    text: modelData.name
                    shortcutText: presetKey.nativeText
                    Shortcut {
                        id: presetKey
                        sequence: ({ basmala: "B", istiadha: "A" })[preset.modelData.id] ?? ""
                        enabled: actions.keyboardActive && actions.draftState.recitation
                        autoRepeat: false
                        onActivated: preset.triggered()
                    }
                    onTriggered: actions.draftState.submitPreset(modelData.id)
                }
                onObjectAdded: (index, item) => presets.insertItem(index, item)
                onObjectRemoved: (index, item) => presets.removeItem(item)
            }
        }
    }

    CaptionAction {
        id: actionButton
        objectName: "subtitleActionsButton"
        visible: actions.draftState.recitation
        text: qsTrId("editor.subtitle.actions")
        onClicked: actionMenu.visible ? actionMenu.close() : actionMenu.open()

        SubtitleActionsMenu {
            id: actionMenu
            objectName: "subtitleActionsMenu"
            y: actionButton.height
            theme: actions.theme
            selection: actions.words.wordSelection
            keyboardActive: actions.keyboardActive && actions.draftState.recitation
            markButton: markStart
            markKey: markStartShortcut.nativeText
            submitKey: submitShortcut.nativeText
            submitButton: submitActions.submitButton
            cancelButton: submitActions.cancelButton
            editButton: editSelected
        }
    }

    CaptionAction {
        id: markStart
        objectName: "markSubtitleStartButton"
        enabled: !actions.draftState.editing
        text: actions.phoneCaptions ? qsTrId("editor.subtitle.markStartShort") : qsTrId("editor.subtitle.markNextStart")
        ToolTip.visible: hovered
        ToolTip.text: markStartShortcut.nativeText
        onClicked: actions.draftState.markedStartUs = Math.max(0, Math.round(actions.draftState.positionUs))
    }

    CaptionAction {
        id: editSelected
        objectName: "editSelectedSubtitleButton"
        visible: actions.selectionEditable && Boolean(actions.subtitle)
            && (actions.draftState.recitation
                ? ["quranFragment", "presetFormula"].includes(actions.subtitle?.content?.kind)
                : ["freeText", "quranFragment", "structuredTranscript"].includes(actions.subtitle?.content?.kind))
        enabled: !actions.draftState.editing
        text: qsTrId("editor.subtitle.editSelected")
        onClicked: actions.draftState.editCue(actions.subtitle)
    }

    CaptionAction {
        objectName: "importSrtButton"
        visible: !actions.draftState.recitation && actions.importAvailable
        text: qsTrId("editor.subtitle.importSrt")
        onClicked: actions.importRequested()
    }

    SubtitleSubmitActions {
        id: submitActions
        parent: actions.phoneCaptions ? actions : actions.submitDock
        Layout.row: actions.submitDock.columns === 1 ? 1 : 0
        Layout.column: actions.submitDock.columns - 1
        Layout.alignment: Qt.AlignRight | Qt.AlignTop
        layoutDirection: phoneCaptions ? Qt.LeftToRight : Qt.RightToLeft
        draftState: actions.draftState
        theme: actions.theme
        phoneCaptions: actions.phoneCaptions
    }
}
