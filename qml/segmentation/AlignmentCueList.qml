pragma ComponentBehavior: Bound

import QtQuick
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
    ScrollBar.vertical: ScrollBar {}
    delegate: ColumnLayout {
        id: cue
        required property var modelData
        readonly property var content: modelData.content
        width: list.width - 12
        spacing: 1
        Label {
            Layout.fillWidth: true
            color: list.theme.secondaryText
            wrapMode: Text.Wrap
            text: cue.content.kind === "quranFragment"
                ? qsTrId("segmentation.range").arg(cue.content.surah).arg(cue.content.ayah)
                    .arg(cue.content.firstWord + 1).arg(cue.content.lastWord + 1)
                : qsTrId("editor.subtitle.formula")
        }
        Label {
            color: list.theme.muted
            text: (cue.modelData.inUs / 1000000).toFixed(2) + " – " + (cue.modelData.outUs / 1000000).toFixed(2)
        }
        Label {
            Layout.fillWidth: true
            color: list.theme.text
            text: cue.modelData.text
            font.family: list.quranFont
            wrapMode: Text.Wrap
            horizontalAlignment: Text.AlignRight
        }
    }
}
