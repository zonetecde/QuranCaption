pragma ComponentBehavior: Bound

import QtQuick
import QtQuick.Controls
import QtQuick.Layouts
import "../components"

EditorPanel {
    id: workspace

    required property var store
    required property var subtitle
    required property bool selectionEditable
    readonly property bool inputActive: dialog.visible

    SubtitleTranslationDialog {
        id: dialog
        store: workspace.store
        theme: workspace.theme
    }

    ScrollView {
        id: scroll
        anchors.fill: parent
        anchors.margins: 12
        contentWidth: availableWidth
        clip: true

        ColumnLayout {
            width: scroll.availableWidth
            spacing: 12

            Label {
                Layout.fillWidth: true
                text: workspace.subtitle
                    ? workspace.store.subtitleText(workspace.subtitle.content) || qsTrId("editor.subtitle.unavailable")
                    : qsTrId("editor.subtitle.selectForTranslation")
                color: workspace.theme.text
                textFormat: Text.PlainText
                wrapMode: Text.Wrap
            }

            Repeater {
                model: Array.from(workspace.subtitle?.translations || [])
                Label {
                    required property var modelData
                    Layout.fillWidth: true
                    text: "[" + modelData.language + "] " + modelData.text
                    color: workspace.theme.secondaryText
                    textFormat: Text.PlainText
                    wrapMode: Text.Wrap
                }
            }

            Button {
                objectName: "editSubtitleTranslationButton"
                enabled: workspace.selectionEditable && Boolean(workspace.subtitle)
                    && workspace.subtitle?.content?.formulaId !== "silence"
                text: qsTrId("editor.subtitle.translation")
                onClicked: dialog.openFor(workspace.subtitle)
            }
        }
    }
}
