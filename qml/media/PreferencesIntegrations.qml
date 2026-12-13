pragma ComponentBehavior: Bound
import QtQuick
import QtQuick.Controls
import QtQuick.Layouts
import "../components"

ColumnLayout {
    id: integrations
    required property var prefs
    property int revision: 0
    spacing: 16
    Connections {
        target: integrations.prefs.settings ?? null
        ignoreUnknownSignals: true
        /** Refreshes stock connection states after an atomic settings write. @returns {void} */
        function onMediaKeysChanged() { ++integrations.revision }
    }
    Connections {
        target: integrations.prefs.credentials ?? null
        ignoreUnknownSignals: true
        /** Clears the private draft once the credential is saved or removed. @returns {void} */
        function onSaved() { integrations.prefs.editing = "" }
    }
    Repeater {
        model: [
            {id: "pixabay", name: "Pixabay", url: "https://pixabay.com/api/docs/"},
            {id: "pexels", name: "Pexels", url: "https://www.pexels.com/api/"},
            {id: "huggingface", name: qsTrId("prefs.hfName"), url: "https://huggingface.co/settings/tokens/new?preset=read-only&displayName=Quran%20Caption"}
        ]
        Frame {
            id: card
            required property var modelData
            objectName: "integration-" + modelData.id
            Layout.fillWidth: true
            padding: integrations.prefs.compact ? 9 : 16
            readonly property bool hf: modelData.id === "huggingface"
            readonly property bool connected: hf ? Boolean(integrations.prefs.segmentation?.hasCloudToken)
                : integrations.revision >= 0 && Boolean(integrations.prefs.settings?.hasMediaKey?.(modelData.id))
            readonly property bool expanded: integrations.prefs.editing === modelData.id
            onExpandedChanged: {
                draft.clear()
                if (expanded && integrations.visible) draft.forceActiveFocus()
            }
            background: Rectangle {
                radius: 12
                color: integrations.prefs.theme.bg
                border.color: card.expanded ? integrations.prefs.theme.accent : integrations.prefs.theme.line
            }
            contentItem: ColumnLayout {
                spacing: 12
                RowLayout {
                    Layout.fillWidth: true
                    ColumnLayout {
                        Layout.fillWidth: true
                        Label {
                            Layout.fillWidth: true
                            text: card.modelData.name
                            font.pixelSize: 16
                            font.weight: Font.DemiBold
                            color: integrations.prefs.theme.text
                            wrapMode: Text.Wrap
                        }
                        Label {
                            objectName: "state-" + card.modelData.id
                            text: card.connected ? qsTrId("media.source.connected") : qsTrId("prefs.disconnected")
                            font.pixelSize: 12
                            color: card.connected ? integrations.prefs.theme.success : integrations.prefs.theme.muted
                        }
                    }
                    AppButton {
                        objectName: "manage-" + card.modelData.id
                        text: card.expanded ? qsTrId("common.cancel") : card.connected ? qsTrId("media.source.manage") : qsTrId("media.source.connect")
                        onClicked: {
                            integrations.prefs.credentials?.cancel()
                            integrations.prefs.editing = card.expanded ? "" : card.modelData.id
                        }
                    }
                }
                Label {
                    visible: card.expanded && card.hf
                    Layout.fillWidth: true
                    textFormat: Text.StyledText
                    wrapMode: Text.Wrap
                    color: integrations.prefs.theme.secondaryText
                    linkColor: integrations.prefs.theme.accent
                    text: qsTrId("prefs.hfGuide").arg(card.modelData.url)
                    onLinkActivated: link => Qt.openUrlExternally(link)
                }
                AppTextField {
                    id: draft
                    objectName: "draft-" + card.modelData.id
                    Layout.fillWidth: true
                    visible: card.expanded
                    placeholderText: card.hf ? qsTrId("segmentation.tokenHint") : qsTrId("media.source.key")
                    Accessible.name: card.modelData.name + " " + placeholderText
                    echoMode: TextInput.Password
                    selectByMouse: true
                    onAccepted: if (verify.enabled) verify.click()
                }
                GridLayout {
                    visible: card.expanded
                    Layout.fillWidth: true
                    columns: width < 330 ? 1 : 3
                    AppButton {
                        visible: !card.hf
                        flat: true
                        text: qsTrId("media.source.getKey")
                        onClicked: Qt.openUrlExternally(card.modelData.url)
                    }
                    AppButton {
                        objectName: "remove-" + card.modelData.id
                        visible: card.connected
                        text: qsTrId("media.source.remove")
                        onClicked: integrations.prefs.credentials.remove(card.modelData.id)
                    }
                    AppButton {
                        id: verify
                        objectName: "verify-" + card.modelData.id
                        // Qt treats a single ampersand in a button as a mnemonic.
                        text: integrations.prefs.credentials?.busy ? qsTrId("prefs.verifying")
                            : qsTrId("media.source.verify").replace("&", "&&")
                        highlighted: enabled
                        enabled: Boolean(integrations.prefs.credentials) && !integrations.prefs.credentials.busy && /^\S+$/.test(draft.text.trim())
                        onClicked: integrations.prefs.credentials.verify(card.modelData.id, draft.text)
                    }
                }
                Label {
                    visible: card.expanded && text.length > 0
                    Layout.fillWidth: true
                    wrapMode: Text.Wrap
                    text: integrations.prefs.credentials?.error ?? ""
                    color: integrations.prefs.theme.error
                }
            }
        }
    }
}
