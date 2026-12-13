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
    property string quranFont
    readonly property bool inputActive: dialog.visible

    SubtitleTranslationDialog {
        id: dialog
        store: workspace.store
        theme: workspace.theme
    }

    ScrollView {
        id: scroll
        anchors.fill: parent
        anchors.margins: 16
        contentWidth: availableWidth
        clip: true

        ColumnLayout {
            width: scroll.availableWidth
            spacing: 12

            EditorPanel.Heading {
                title: qsTrId("editor.workspace.translations")
                symbol: "translate"
                Layout.bottomMargin: 12
            }

            Label {
                readonly property bool arabic: workspace.subtitle?.content?.kind === "quranFragment"
                    || workspace.subtitle?.content?.kind === "presetFormula"
                Layout.fillWidth: true
                text: workspace.subtitle
                    ? workspace.store.subtitleText(workspace.subtitle.content) || qsTrId("editor.subtitle.unavailable")
                    : qsTrId("editor.subtitle.selectForTranslation")
                color: workspace.subtitle ? workspace.theme.text : workspace.theme.muted
                font.family: arabic && workspace.quranFont ? workspace.quranFont : scroll.font.family
                font.pixelSize: arabic ? 30 : 14
                horizontalAlignment: arabic ? Text.AlignRight : Text.AlignLeft
                textFormat: Text.PlainText
                wrapMode: Text.Wrap
            }

            Repeater {
                model: Array.from(workspace.subtitle?.translations || [])
                Pane {
                    required property var modelData
                    id: translation
                    Layout.fillWidth: true
                    padding: 16
                    background: Rectangle {
                        color: workspace.theme.surface
                        border.color: workspace.theme.line
                        radius: 8
                    }
                    contentItem: ColumnLayout {
                        spacing: 8
                        Label {
                            Layout.fillWidth: true
                            text: translation.modelData.language
                            textFormat: Text.PlainText
                            font.pixelSize: 14
                            font.weight: Font.Medium
                            color: workspace.theme.text
                            wrapMode: Text.Wrap
                        }
                        Rectangle { Layout.fillWidth: true; implicitHeight: 1; color: workspace.theme.line }
                        Label {
                            Layout.fillWidth: true
                            text: translation.modelData.text
                            textFormat: Text.PlainText
                            font.pixelSize: 14
                            color: workspace.theme.secondaryText
                            wrapMode: Text.Wrap
                        }
                    }
                }
            }

            AppButton {
                objectName: "editSubtitleTranslationButton"
                Layout.fillWidth: true
                Layout.minimumHeight: 48
                highlighted: enabled
                enabled: workspace.selectionEditable && Boolean(workspace.subtitle)
                text: workspace.subtitle?.translations?.length ? qsTrId("editor.subtitle.translation")
                    : qsTrId("editor.subtitle.addTranslation")
                onClicked: dialog.openFor(workspace.subtitle)
            }
        }
    }
}
