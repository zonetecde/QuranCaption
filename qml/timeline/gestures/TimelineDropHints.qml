pragma ComponentBehavior: Bound

import QtQuick

QtObject {
    required property var gesture
    readonly property var viewport: gesture.viewport
    readonly property var draft: gesture.draft
    readonly property bool inside: Boolean(draft && gesture.target.containsPoint(draft.point))
    readonly property string sourceId: inside ? draft.sourceId : ""
    readonly property bool fromBin: Boolean(draft?.fromBin)
    readonly property string kindKey: draft ? draft.kinds.join(",") : ""
    readonly property bool hasLocks: viewport.dataModel.lanes.some(lane => lane.locked)
    // Only protected overwrites can change track eligibility as the horizontal position changes.
    readonly property real checkTime: hasLocks && draft ? draft.positionUs : 0
    readonly property var eligible: {
        const result = new Set()
        if (!sourceId)
            return result
        const kinds = kindKey.split(",")
        const selection = viewport.selection
        const ids = !fromBin && selection.selectedById[sourceId] ? selection.clipIds : []
        const reserved = viewport.dataModel.project.quranTrackId
        const checkPlan = hasLocks || (!fromBin && (ids.length > 1 || selection.groupsByClip[sourceId]
            || (reserved && kinds.includes("subtitle"))))
        for (const lane of viewport.displayedLanes) {
            if (!gesture.target.acceptsLane(lane, kinds))
                continue
            if (!checkPlan || gesture.store.previewDrop?.(sourceId, fromBin, checkTime, lane.id,
                    gesture.target.creationEdge(lane), ids)?.tracks)
                result.add(lane.id || lane.kind)
        }
        return result
    }
}
