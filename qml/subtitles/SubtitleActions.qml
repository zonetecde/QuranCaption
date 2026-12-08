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
    required property Item submitDock

    readonly property alias menuVisible: presets.visible

    signal importRequested()

    Shortcut {
        sequence: "Up"
        enabled: actions.keyboardActive && actions.draftState.recitation
        onActivated: actions.words.selectNextWord()
    }

    Shortcut {
        sequence: "Down"
        enabled: actions.keyboardActive && actions.draftState.recitation
        onActivated: actions.words.selectPreviousWord()
    }

    Shortcut {
        sequences: ["Return", "Enter"]
        enabled: actions.keyboardActive && actions.draftState.canSave
        autoRepeat: false
        onActivated: actions.draftState.submit(actions.draftState.draft)
    }

    Shortcut {
        id: markStartShortcut
        sequence: "Shift+I"
        enabled: actions.keyboardActive && !actions.draftState.editing
        autoRepeat: false
        onActivated: markStart.clicked()
    }

    Shortcut {
        id: silence
        sequence: "S"
        enabled: actions.keyboardActive && actions.draftState.recitation
        autoRepeat: false
        onActivated: actions.draftState.submitPreset("silence")
    }

    Shortcut {
        id: basmala
        sequence: "B"
        enabled: actions.keyboardActive && actions.draftState.recitation
        autoRepeat: false
        onActivated: actions.draftState.submitPreset("basmala")
    }

    Shortcut {
        id: istiadha
        sequence: "A"
        enabled: actions.keyboardActive && actions.draftState.recitation
        autoRepeat: false
        onActivated: actions.draftState.submitPreset("istiadha")
    }

    Layout.fillWidth: true
    spacing: phoneCaptions ? 2 : 6

    component CaptionAction: Button {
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
        onClicked: presets.open()

        EditorMenu {
            id: presets
            y: presetButton.height
            theme: actions.theme

            Instantiator {
                model: actions.draftState.recitation ? actions.draftState.store.subtitleFormulas?.() || [] : []
                delegate: EditorMenu.Command {
                    required property var modelData
                    text: modelData.name
                    shortcutText: modelData.id === "silence" ? silence.nativeText
                        : modelData.id === "basmala" ? basmala.nativeText
                            : modelData.id === "istiadha" ? istiadha.nativeText : ""
                    onTriggered: actions.draftState.submitPreset(modelData.id)
                }
                onObjectAdded: (index, item) => presets.insertItem(index, item)
                onObjectRemoved: (index, item) => presets.removeItem(item)
            }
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
        parent: actions.phoneCaptions ? actions : actions.submitDock
        draftState: actions.draftState
        theme: actions.theme
        phoneCaptions: actions.phoneCaptions
    }
}
