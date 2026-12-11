pragma ComponentBehavior: Bound

import QtQuick
import QtQuick.Controls
import QtQuick.Layouts
import "../components"
import "SubtitleReview.js" as Review

AppItemDelegate {
    id: row
    required property var reviewPanel
    required property int index
    required property var modelData
    readonly property var fragment: modelData.content
    readonly property color severity: Review.issueColor(modelData.reviewIssue, theme)
    theme: reviewPanel.editor.theme
    objectName: "reviewClip-" + modelData.id
    implicitHeight: Math.max(48, contentItem.implicitHeight + 14)
    leftPadding: 10
    rightPadding: 8
    verticalPadding: 7
    text: fragment.kind === "quranFragment" ? qsTrId("segmentation.range").arg(fragment.surah)
        .arg(fragment.ayah).arg(fragment.firstWord + 1).arg(fragment.lastWord + 1)
        : reviewPanel.editor.store.subtitleText(fragment)
    Accessible.name: text + ", " + reason.text + ", " + time.text
    contentItem: ColumnLayout {
        spacing: 3
        RowLayout {
            Layout.fillWidth: true
            Label {
                id: reason
                Layout.fillWidth: true
                text: Review.issueLabel(row.modelData.reviewIssue)
                color: row.enabled ? row.severity : row.theme.muted
                font.weight: Font.DemiBold
                font.pixelSize: 12
                wrapMode: Text.Wrap
            }
            Label {
                id: time
                color: row.theme.secondaryText
                text: row.reviewPanel.timeline.timeLabel(row.modelData.inUs, false)
                font.pixelSize: 12
            }
        }
        Label {
            Layout.fillWidth: true
            text: row.text
            color: row.enabled ? row.theme.text : row.theme.muted
            wrapMode: Text.Wrap
        }
    }
    background: Rectangle {
        radius: 5
        color: row.highlighted || row.hovered ? row.theme.elevated : row.theme.surface
        border.width: row.visualFocus ? 2 : 0
        border.color: row.theme.accent
        Rectangle {
            x: 2
            anchors.verticalCenter: parent.verticalCenter
            width: 3
            height: parent.height - 12
            radius: 1.5
            color: row.severity
        }
    }
}
