pragma ComponentBehavior: Bound

import QtQuick
import QtQuick.Controls
import "../components"
import QtQuick.Layouts
import "SubtitleReview.js" as Review

FocusScope {
    id: panel
    objectName: "subtitleReviewPanel"
    required property var editor
    required property var timeline
    required property SubtitleWorkspace subtitleEditor
    readonly property var clips: timeline.subtitleReview.pending
    readonly property int selectedIndex: clips.findIndex(clip => clip.id === timeline.selectedSubtitle?.id)
    signal chosen()

    /**
     * Reveals the cue and opens its saved range in the existing editor.
     * @param {Object} clip The flagged subtitle.
     * @returns {void}
     */
    function choose(clip) {
        if (!editor.manualSegmentation)
            editor.store.setSegmentationMode("manual")
        timeline.selectSubtitle(clip.id)
        timeline.jumpToPoint(clip.inUs, false)
        if (timeline.selectionEditable)
            subtitleEditor.editCue(clip)
        else
            subtitleEditor.cancelEdit()
        chosen()
        subtitleEditor.forceActiveFocus(Qt.OtherFocusReason)
    }

    /**
     * Wraps to the neighboring issue, starting from the playhead.
     * @param {boolean} forward Whether to move forward in timeline order.
     * @returns {void}
     */
    function navigate(forward) {
        const time = editor.preview.positionUs
        if (selectedIndex >= 0 && clips[selectedIndex].inUs === time) {
            choose(clips[(selectedIndex + (forward ? 1 : -1) + clips.length) % clips.length])
            return
        }
        const ordered = forward ? clips : clips.slice().reverse()
        choose(ordered.find(clip => forward ? clip.inUs >= time : clip.inUs <= time) || ordered[0])
    }

    ColumnLayout {
        anchors.fill: parent
        anchors.margins: 6
        spacing: 2

        Label {
            Layout.fillWidth: true
            color: panel.editor.theme.text
            text: qsTrId("segmentation.reviewCount").arg(panel.clips.length)
            wrapMode: Text.Wrap
            font.weight: Font.DemiBold
        }
        RowLayout {
            Layout.fillWidth: true
            spacing: 4
            Repeater {
                model: [false, true]
                ToolButton {
                    required property bool modelData
                    objectName: modelData ? "reviewNextClip" : "reviewPreviousClip"
                    Layout.fillWidth: true
                    implicitHeight: panel.editor.mobile ? 48 : 32
                    text: panel.editor.symbolFont ? (modelData ? "skip_next" : "skip_previous") : Accessible.name
                    font.family: panel.editor.symbolFont
                    Accessible.name: modelData ? qsTrId("segmentation.reviewNext") : qsTrId("segmentation.reviewPrevious")
                    ToolTip.visible: hovered
                    ToolTip.text: Accessible.name
                    onClicked: panel.navigate(modelData)
                }
            }
        }
        ListView {
            Layout.fillWidth: true
            Layout.fillHeight: true
            clip: true
            model: panel.clips
            currentIndex: panel.selectedIndex
            ScrollBar.vertical: ScrollBar {}
            delegate: AppItemDelegate {
                theme: panel.editor.theme
                id: row
                required property var modelData
                readonly property var fragment: modelData.content
                readonly property string reason: Review.issueLabel(modelData.reviewIssue)
                objectName: "reviewClip-" + modelData.id
                width: ListView.view.width
                implicitHeight: Math.max(48, contentItem.implicitHeight + 10)
                leftPadding: 8
                rightPadding: 6
                topPadding: 4
                bottomPadding: 4
                highlighted: ListView.isCurrentItem
                text: fragment.kind === "quranFragment" ? qsTrId("segmentation.range").arg(fragment.surah)
                    .arg(fragment.ayah).arg(fragment.firstWord + 1).arg(fragment.lastWord + 1)
                    : panel.editor.store.subtitleText(fragment)
                Accessible.name: text + ", " + reason + ", " + panel.timeline.timeLabel(modelData.inUs, true)
                onClicked: panel.choose(modelData)
                contentItem: Column {
                    Label {
                        width: parent.width
                        text: row.text
                        color: panel.editor.theme.text
                        wrapMode: Text.Wrap
                    }
                    Label {
                        width: parent.width
                        text: panel.timeline.timeLabel(row.modelData.inUs, false) + " · " + row.reason
                        color: Review.issueColor(row.modelData.reviewIssue, panel.editor.theme)
                        wrapMode: Text.Wrap
                        font.pixelSize: 12
                    }
                }
                background: Rectangle {
                    color: row.highlighted || row.hovered ? panel.editor.theme.surface : "transparent"
                }
            }
        }
    }
}
