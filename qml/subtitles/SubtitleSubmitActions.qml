pragma ComponentBehavior: Bound

import QtQuick
import QtQuick.Controls

Row {
    id: actions

    required property SubtitleDraft draftState
    required property var theme
    readonly property alias submitButton: submit
    readonly property alias cancelButton: cancel
    property bool phoneCaptions: false
    spacing: phoneCaptions ? 2 : 5

    component SubmitButton: Button {
        implicitHeight: actions.phoneCaptions ? 48 : Math.max(implicitBackgroundHeight + topInset + bottomInset,
            implicitContentHeight + topPadding + bottomPadding)
        topInset: actions.phoneCaptions ? 7 : 0
        bottomInset: topInset
    }

    SubmitButton {
        id: submit
        objectName: "saveSubtitleButton"
        highlighted: actions.phoneCaptions
        Binding {
            when: actions.phoneCaptions
            submit.palette.dark: actions.theme.accent
            submit.palette.brightText: actions.theme.accentText
        }
        text: actions.draftState.editing ? qsTrId("editor.subtitle.save") : qsTrId("editor.subtitle.place")
        enabled: actions.draftState.canSave
        onClicked: actions.draftState.submit(actions.draftState.draft)
    }

    SubmitButton {
        id: cancel
        objectName: "cancelSubtitleButton"
        visible: Boolean(actions.draftState.editing) || actions.draftState.markedStartUs >= 0
        flat: actions.phoneCaptions
        implicitWidth: actions.phoneCaptions ? Math.max(48, implicitContentWidth + leftPadding + rightPadding)
            : Math.max(implicitBackgroundWidth + leftInset + rightInset, implicitContentWidth + leftPadding + rightPadding)
        text: qsTrId("common.cancel")
        onClicked: {
            if (actions.draftState.editing)
                actions.draftState.cancelEdit()
            else
                actions.draftState.markedStartUs = -1
        }
    }
}
