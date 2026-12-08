pragma ComponentBehavior: Bound

import QtQuick
import QtQuick.Controls

SplitView {
    id: trackGroups
    required property var timeline
    readonly property int dividerHeight: 6
    readonly property int starterHeight: timeline.trackHeight * (timeline.hideVideoTracks ? 2 : 3) + dividerHeight
    readonly property real panesHeight: Math.max(0, height - dividerHeight)
    readonly property real minimumGroupHeight: Math.min(timeline.trackHeight, panesHeight / 2)
    readonly property real pictureAvailable: pictureGroup.height
    readonly property real audioAvailable: audioGroup.height
    property real audioShare: -1
    readonly property real preferredAudioHeight: {
        if (audioShare >= 0)
            return Math.round(panesHeight * audioShare)
        const base = timeline.laneGeometry.baseHeights
        const total = base.picture + base.audio
        if (panesHeight >= total && total > 0)
            return Math.round(panesHeight * base.audio / total)
        return Math.round(Math.min(base.audio, Math.max(panesHeight * 0.42, panesHeight - base.picture)))
    }
    orientation: Qt.Vertical

    onResizingChanged: {
        if (!resizing && panesHeight > 0) {
            const preferred = audioGroup.SplitView.preferredHeight
            if (preferred !== preferredAudioHeight)
                audioShare = preferred / panesHeight
            audioGroup.SplitView.preferredHeight = Qt.binding(() => trackGroups.preferredAudioHeight)
        }
    }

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
        SplitView.preferredHeight: trackGroups.preferredAudioHeight
    }
}
