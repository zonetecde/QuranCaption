pragma ComponentBehavior: Bound

import QtQuick
import QtQuick.Controls
import "../components"
import QtQuick.Layouts

FocusScope {
    id: panel
    objectName: "subtitleReviewPanel"
    required property var editor
    required property var timeline
    required property SubtitleWorkspace subtitleEditor
    readonly property var clips: timeline.subtitleReview.pending
    readonly property var activeClips: timeline.subtitleReview.activeClips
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
        if (!activeClips.length)
            return
        const time = editor.preview.positionUs
        if (selectedIndex >= 0 && selectedIndex < activeClips.length && activeClips[selectedIndex].inUs === time) {
            choose(activeClips[(selectedIndex + (forward ? 1 : -1) + activeClips.length) % activeClips.length])
            return
        }
        const ordered = forward ? activeClips : activeClips.slice().reverse()
        choose(ordered.find(clip => forward ? clip.inUs >= time : clip.inUs <= time) || ordered[0])
    }

    ColumnLayout {
        anchors.fill: parent
        anchors.margins: 8
        spacing: 6

        GridLayout {
            Layout.fillWidth: true
            columns: panel.width < 190 ? 1 : 2
            rowSpacing: 4
            Label {
                Layout.fillWidth: true
                color: panel.editor.theme.text
                text: qsTrId("segmentation.reviewCount").arg(panel.clips.length)
                wrapMode: Text.Wrap
                font.weight: Font.DemiBold
            }
            Row {
                spacing: 3
                Repeater {
                    model: [false, true]
                    AppButton {
                        required property bool modelData
                        objectName: modelData ? "reviewNextClip" : "reviewPreviousClip"
                        implicitHeight: panel.editor.mobile ? 48 : 30
                        implicitWidth: panel.editor.mobile ? 48 : 30
                        horizontalPadding: 2
                        verticalPadding: 2
                        text: panel.editor.symbolFont ? (modelData ? "chevron_right" : "chevron_left")
                            : (modelData ? "›" : "‹")
                        font.family: panel.editor.symbolFont || Qt.application.font.family
                        font.pixelSize: 20
                        Accessible.name: modelData ? qsTrId("segmentation.reviewNext") : qsTrId("segmentation.reviewPrevious")
                        ToolTip.visible: hovered || visualFocus
                        ToolTip.text: Accessible.name
                        onClicked: panel.navigate(modelData)
                    }
                }
            }
        }
        Label {
            visible: panel.activeClips.length < panel.clips.length
            Layout.fillWidth: true
            text: qsTrId("segmentation.reviewPriority")
            color: panel.editor.theme.secondaryText
            font.pixelSize: 12
            wrapMode: Text.Wrap
        }
        ListView {
            Layout.fillWidth: true
            Layout.fillHeight: true
            clip: true
            spacing: 4
            model: panel.clips
            currentIndex: panel.selectedIndex
            ScrollBar.vertical: AppScrollBar {}
            delegate: SubtitleReviewRow {
                reviewPanel: panel
                width: ListView.view.width
                enabled: index < panel.activeClips.length
                highlighted: ListView.isCurrentItem
                onClicked: panel.choose(modelData)
            }
        }
    }
}
