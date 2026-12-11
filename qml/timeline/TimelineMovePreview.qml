pragma ComponentBehavior: Bound

import QtQuick
import QtQuick.Controls
import "TimelineGeometry.js" as TimelineGeometry
import "clips"
import "gestures"

Item {
    id: movePreview

    required property Flickable viewport
    required property TimelineDropGesture gesture
    required property TimelineData dataModel
    required property var theme
    required property var visualLanes
    required property var media
    required property int gutterWidth
    required property real pixelsPerSecond

    readonly property var placement: gesture.placement
    readonly property var projected: Array.from(placement?.clips || [])
    readonly property var addedLanes: gesture.trackLayout || dataModel.draftNeedsLane ? visualLanes.filter(
        lane => lane.id && !dataModel.lanes.some(existing => existing.id === lane.id)) : []
    readonly property var projectedById: {
        const byId = Object.create(null)
        for (const clip of projected)
            byId[clip.id] = clip
        return byId
    }

    /**
     * Identifies changes in on-screen geometry or source offset.
     * @param {Object} clip The prior occurrence.
     * @param {Object} candidate The projected occurrence.
     * @returns {boolean} Whether the original must give way to the projected clip.
     */
    function changed(clip, candidate) {
        return !clip || !candidate || clip.trackId !== candidate.trackId || clip.inUs !== candidate.inUs
            || clip.outUs !== candidate.outUs || clip.sourceInUs !== candidate.sourceInUs
    }

    /**
     * Indicates when the drop draft replaces an original clip.
     * @param {Object} clip The occurrence in the committed project.
     * @returns {boolean} Whether to hide its visuals while retaining its pointer grab.
     */
    function hides(clip) {
        return Boolean(placement) && changed(clip, projectedById[clip.id])
    }

    Repeater {
        model: movePreview.addedLanes
        Rectangle {
            id: addedTrack
            required property var modelData
            objectName: "dropPreviewTrack-" + modelData.id
            y: modelData.top
            width: movePreview.width
            height: modelData.height
            color: movePreview.theme.surface
            border.color: !movePreview.gesture.draft && modelData.id === movePreview.dataModel.draftTrackId
                ? movePreview.theme.subtitleTarget : movePreview.theme.accent

            Label {
                anchors.verticalCenter: parent.verticalCenter
                leftPadding: 8
                rightPadding: 4
                width: movePreview.gutterWidth
                elide: Text.ElideRight
                color: addedTrack.border.color
                text: qsTrId("editor.timeline.newTrack").arg(addedTrack.modelData.label)
            }
        }
    }

    Item {
        x: movePreview.gutterWidth
        width: Math.max(0, movePreview.width - x)
        height: movePreview.height
        clip: true

        Repeater {
            model: movePreview.projected.filter(clip => movePreview.visualLanes.some(lane => lane.id === clip.trackId)
                && movePreview.changed(movePreview.dataModel.clipsById[clip.id], clip))
            ProjectedClip {}
        }
        Loader {
            active: !movePreview.gesture.draft && Boolean(movePreview.dataModel.draftTrackId)
                && movePreview.visualLanes.some(lane => lane.id === movePreview.dataModel.draftTrackId)
            sourceComponent: ProjectedClip {
                objectName: "subtitleDraftPreview"
                readonly property string targetTrackId: movePreview.dataModel.draftTrackId
                onTargetTrackIdChanged: Qt.callLater(revealTarget)
                /** Reveals the current target after its projected lane has been laid out. */
                function revealTarget() {
                    if (visible && row && targetTrackId)
                        movePreview.viewport.navigation.revealTrack(targetTrackId)
                }
                modelData: ({ trackId: movePreview.dataModel.draftTrackId, content: movePreview.dataModel.subtitleDraft,
                    inUs: movePreview.viewport.nextSubtitleStartUs,
                    outUs: Math.round(movePreview.viewport.preview.positionUs) })
                opacity: 0.55
                assetName: movePreview.dataModel.draftText
            }
        }
        component ProjectedClip: ClipVisual {
            required property var modelData
            readonly property var row: movePreview.visualLanes.find(lane => lane.id === modelData.trackId)
            readonly property bool moving: Array.from(movePreview.placement?.movingIds || []).includes(modelData.id)
            objectName: "movePreview-" + modelData.id
            visible: Boolean(row)
            opacity: row?.outputEnabled === false ? 0.42 : 1
            x: -movePreview.viewport.contentX + TimelineGeometry.timeToPixels(modelData.inUs, pixelsPerSecond)
            y: (row?.top ?? 0) + 3
            height: row ? row.height - 6 : 0
            highlighted: moving

            clipData: modelData
            quranFont: movePreview.viewport.quranFont
            reviewResolved: Boolean(modelData.reviewed)
            kind: row?.kind || ""
            theme: movePreview.theme
            assetName: moving && movePreview.gesture.draft?.source ? movePreview.gesture.draft.source.title
                || movePreview.gesture.draft.source.name : movePreview.dataModel.clipName(modelData)
            sourceDurationUs: movePreview.dataModel.sourceDuration(modelData)
            timelineMedia: movePreview.media
            clipStartUs: modelData.inUs
            clipEndUs: modelData.outUs
            sourceStartUs: modelData.sourceInUs || 0
            viewportStartUs: TimelineGeometry.pixelsToTime(movePreview.viewport.contentX, pixelsPerSecond)
            viewportEndUs: TimelineGeometry.pixelsToTime(movePreview.viewport.contentX
                + movePreview.width - movePreview.gutterWidth, pixelsPerSecond)
            pixelsPerSecond: movePreview.pixelsPerSecond
            mediaInViewport: kind !== "subtitle" && visible
            allowMediaRequests: Boolean(movePreview.gesture.draft?.fromBin) && !movePreview.gesture.draft?.source && moving
            labelMargin: 6
        }
    }
}
