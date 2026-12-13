pragma ComponentBehavior: Bound

import QtQuick
import QtQuick.Controls
import "../app"
import "../components"

Row {
    id: actions

    required property SubtitleDraft draftState
    required property var theme
    readonly property alias submitButton: submit
    readonly property alias cancelButton: cancel
    property bool phoneCaptions: false
    spacing: phoneCaptions ? 2 : 5

    component SubmitButton: AppButton {
        horizontalPadding: 8
        implicitHeight: actions.phoneCaptions ? 48 : Math.max(implicitBackgroundHeight + topInset + bottomInset,
            implicitContentHeight + topPadding + bottomPadding)
        topInset: actions.phoneCaptions ? 7 : 0
        bottomInset: topInset
    }

    Item {
        id: submitTarget
        implicitWidth: submit.implicitWidth
        implicitHeight: submit.implicitHeight

        ProjectPrimaryButton {
            id: submit
            objectName: "saveSubtitleButton"
            anchors.fill: parent
            theme: actions.theme
            implicitHeight: actions.phoneCaptions ? 48 : 36
            topInset: actions.phoneCaptions ? 7 : 0
            bottomInset: topInset
            text: actions.draftState.editing ? qsTrId("editor.subtitle.save") : qsTrId("editor.subtitle.place")
            enabled: actions.draftState.canSave
            onClicked: actions.draftState.submit(actions.draftState.draft)
        }

        HoverHandler { id: submitHover }
        ToolTip {
            objectName: "subtitlePlacementTooltip"
            parent: submitTarget
            readonly property bool requested: submitHover.hovered && !submit.enabled && !actions.draftState.editing
            width: Math.min(320, Math.max(1, (submitTarget.Window.window?.width ?? 336) - 16))
            x: (submitTarget.width - width) / 2
            y: submitTarget.height + 6
            delay: 500
            visible: requested
            text: requested ? actions.draftState.placementHint() : ""
        }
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
