pragma ComponentBehavior: Bound
import QtQuick
import QtQuick.Controls
import QtQuick.Layouts
import "../app"
import "../components"

ColumnLayout {
    id: editor
    required property var theme
    required property var job
    required property string symbolFont
    readonly property bool saved: Boolean(job?.hasCloudToken)
    property bool editing: false
    spacing: 12

    onEditingChanged: {
        draft.clear()
        if (editing)
            draft.forceActiveFocus()
    }
    onVisibleChanged: if (!visible) editing = false
    Connections {
        target: editor.job ?? null
        ignoreUnknownSignals: true
        /** Closes the draft after the settings file confirms the write. */
        function onCloudTokenSaved() { editor.editing = false }
    }

    Label {
        Layout.fillWidth: true
        text: qsTrId("segmentation.alignment")
        color: editor.theme.text
        font.pixelSize: editor.theme.sectionSize
        font.weight: Font.DemiBold
        rightPadding: actions.width + 6
        verticalAlignment: Text.AlignVCenter
        Layout.preferredHeight: Math.max(implicitHeight, actions.height)
        Item {
            id: actions
            anchors.right: parent.right
            anchors.verticalCenter: parent.verticalCenter
            width: toggle.visible ? toggle.width : badge.width + 4 + replace.width
            height: Math.max(toggle.implicitHeight, badge.implicitHeight, replace.implicitHeight)
            AppButton {
                id: toggle
                anchors.right: parent.right
                anchors.verticalCenter: parent.verticalCenter
                objectName: "tokenToggle"
                visible: !editor.saved || editor.editing
                flat: true
                font.pixelSize: 12
                text: editor.editing ? qsTrId("common.cancel") : qsTrId("segmentation.addToken")
                palette.windowText: editor.theme.accent
                onClicked: editor.editing = !editor.editing
            }
            Label {
                id: badge
                anchors.right: replace.left
                anchors.rightMargin: 4
                anchors.verticalCenter: parent.verticalCenter
                objectName: "savedTokenBadge"
                visible: editor.saved && !editor.editing
                text: "✓  " + qsTrId("segmentation.hfBrand")
                Accessible.name: qsTrId("segmentation.savedToken")
                color: editor.theme.success
                leftPadding: 10
                rightPadding: 10
                topPadding: 4
                bottomPadding: 4
                font.weight: Font.DemiBold
                font.pixelSize: 12
                background: Rectangle {
                    radius: height / 2
                    color: Qt.tint(editor.theme.panel, Qt.alpha(editor.theme.success, 0.2))
                }
            }
            AppButton {
                id: replace
                anchors.right: parent.right
                anchors.verticalCenter: parent.verticalCenter
                objectName: "replaceToken"
                visible: editor.saved && !editor.editing
                flat: true
                implicitWidth: 36
                horizontalPadding: 4
                text: editor.symbolFont ? "edit" : "✎"
                font.family: editor.symbolFont
                font.pixelSize: 17
                Accessible.name: qsTrId("segmentation.replaceToken")
                ToolTip.text: Accessible.name
                ToolTip.visible: hovered || visualFocus
                onClicked: editor.editing = true
            }
        }
    }
    Label {
        objectName: "tokenGuide"
        Layout.fillWidth: true
        wrapMode: Text.Wrap
        color: editor.theme.secondaryText
        linkColor: editor.theme.accent
        textFormat: Text.StyledText
        visible: editor.editing
        text: qsTrId("segmentation.tokenGuide").arg("https://huggingface.co/settings/tokens/new?preset=read-only&displayName=Quran%20Caption")
        onLinkActivated: link => Qt.openUrlExternally(link)
    }
    Label {
        Layout.fillWidth: true
        visible: !editor.editing
        color: editor.theme.secondaryText
        wrapMode: Text.Wrap
        text: editor.saved ? qsTrId("segmentation.savedToken") : qsTrId("segmentation.tokenHelp")
    }
    RowLayout {
        Layout.fillWidth: true
        visible: editor.editing
        AppTextField {
            id: draft
            objectName: "hfToken"
            Layout.fillWidth: true
            Layout.fillHeight: true
            Layout.minimumWidth: 0
            echoMode: TextInput.Password
            selectByMouse: true
            placeholderText: qsTrId("segmentation.tokenHint")
            Accessible.name: qsTrId("segmentation.hfToken")
            onAccepted: if (save.enabled) save.click()
            Keys.onEscapePressed: editor.editing = false
            background: Rectangle {
                radius: 8
                color: editor.theme.bg
                border.color: draft.activeFocus ? editor.theme.accent : editor.theme.line
            }
        }
        ProjectPrimaryButton {
            id: save
            objectName: "saveToken"
            Layout.fillHeight: true
            theme: editor.theme
            text: qsTrId("common.save")
            enabled: Boolean(editor.job) && /^\S+$/.test(draft.text.trim())
            onClicked: editor.job.saveCloudToken(draft.text.trim())
        }
    }
    Label {
        Layout.fillWidth: true
        visible: text.length > 0
        text: editor.job?.cloudTokenError ?? ""
        color: editor.theme.error
        wrapMode: Text.Wrap
    }
}
