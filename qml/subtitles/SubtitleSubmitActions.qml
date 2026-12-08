pragma ComponentBehavior: Bound

import QtQuick
import QtQuick.Controls
import QtQuick.Layouts

RowLayout {
    id: actions

    required property SubtitleDraft draftState

    Button {
        objectName: "saveSubtitleButton"
        text: actions.draftState.editing ? qsTrId("editor.subtitle.save") : qsTrId("editor.subtitle.place")
        enabled: actions.draftState.canSave
        onClicked: actions.draftState.submit(actions.draftState.draft)
    }

    Button {
        visible: Boolean(actions.draftState.editing) || actions.draftState.markedStartUs >= 0
        text: qsTrId("common.cancel")
        onClicked: {
            if (actions.draftState.editing)
                actions.draftState.cancelEdit()
            else
                actions.draftState.markedStartUs = -1
        }
    }
}
