pragma ComponentBehavior: Bound

import QtQuick
import QtQuick.Controls

SplitView {
    id: trackGroups
    required property var timeline
    readonly property int dividerHeight: 6
    readonly property int starterHeight: timeline.trackHeight * 3 + dividerHeight
    readonly property real panesHeight: Math.max(0, height - dividerHeight)
    readonly property real minimumGroupHeight: Math.min(timeline.trackHeight, panesHeight / 2)
    orientation: Qt.Vertical

    /**
     * Resolves the scroll pane for a track kind.
     * @param {string} kind Track kind.
     * @returns {TimelineTrackGroup} The pane that owns its vertical position.
     */
    function groupFor(kind) { return kind === "audio" ? audioGroup : pictureGroup }

    /**
     * Resolves the pane underneath a pointer in viewport coordinates.
     * @param {number} y Vertical pointer position inside the timeline.
     * @returns {?TimelineTrackGroup} The pane, or null over the ruler or divider.
     */
    function groupAt(y) {
        return [pictureGroup, audioGroup].find(group => y >= group.topInTimeline
            && y < group.topInTimeline + group.height) ?? null
    }

    handle: Rectangle {
        objectName: "timelineGroupDivider"
        implicitHeight: trackGroups.dividerHeight
        color: SplitHandle.pressed || SplitHandle.hovered ? trackGroups.timeline.theme.accent : trackGroups.timeline.theme.line
    }
    TimelineTrackGroup {
        id: pictureGroup
        objectName: "timelinePictureGroup"
        timeline: trackGroups.timeline
        audio: false
        SplitView.fillHeight: true
        SplitView.minimumHeight: trackGroups.minimumGroupHeight
    }
    TimelineTrackGroup {
        id: audioGroup
        objectName: "timelineAudioGroup"
        timeline: trackGroups.timeline
        audio: true
        SplitView.minimumHeight: trackGroups.minimumGroupHeight
        SplitView.preferredHeight: Math.round(Math.min(committedHeight, Math.max(trackGroups.panesHeight * 0.42,
            trackGroups.panesHeight - pictureGroup.committedHeight)))
    }
}
