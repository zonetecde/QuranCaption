pragma ComponentBehavior: Bound

import QtQuick
import "../components"
import QtQuick.Controls
import QtQuick.Layouts

ListView {
    id: list
    required property var theme
    required property string quranFont
    clip: true
    Layout.fillWidth: true
    Layout.preferredHeight: Math.min(contentHeight, 200)
    spacing: 8
    ScrollBar.vertical: AppScrollBar {}
    delegate: Pane {
        id: cue
        required property var modelData
        readonly property var content: modelData.content
        width: list.width - 12
        padding: 12
        background: Rectangle {
            radius: 8
            color: list.theme.bg
            border.color: list.theme.line
        }
        contentItem: ColumnLayout {
            spacing: 4
            Label {
                Layout.fillWidth: true
                color: list.theme.secondaryText
                font.pixelSize: 14
                wrapMode: Text.Wrap
                text: cue.content.kind === "quranFragment"
                    ? qsTrId("segmentation.range").arg(cue.content.surah).arg(cue.content.ayah)
                        .arg(cue.content.firstWord + 1).arg(cue.content.lastWord + 1)
                    : qsTrId("editor.subtitle.formula")
            }
            Label {
                color: list.theme.muted
                font.pixelSize: 12
                text: (cue.modelData.inUs / 1000000).toFixed(2) + " – " + (cue.modelData.outUs / 1000000).toFixed(2)
            }
            Label {
                Layout.fillWidth: true
                color: list.theme.text
                text: cue.modelData.text
                font.family: list.quranFont
                font.pixelSize: 24
                wrapMode: Text.Wrap
                horizontalAlignment: Text.AlignRight
            }
        }
    }
}
