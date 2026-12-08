pragma ComponentBehavior: Bound

import QtQuick

QtObject {
    required property string projectId
    required property int defaultHeight
    required property int rulerHeight
    required property var committedLanes
    required property var previewLanes
    property var customHeights: Object.create(null)
    onProjectIdChanged: customHeights = Object.create(null)

    readonly property var lanes: layout(committedLanes)
    readonly property var visualLanes: previewLanes === committedLanes ? lanes : layout(previewLanes)
    readonly property real bottom: Math.max(lanes[lanes.length - 1]?.bottom ?? rulerHeight,
        visualLanes[visualLanes.length - 1]?.bottom ?? rulerHeight)

    /**
     * Resolves the height by track ID so it follows reordering and drop previews.
     * @param {string} id Track ID, or an empty string for a placeholder.
     * @returns {number} The lane height in pixels.
     */
    function heightFor(id) {
        return customHeights[id] ?? defaultHeight
    }

    /**
     * Assigns the bounds used by painting, targeting and scrolling.
     * @param {Array<Object>} source Lanes in timeline order.
     * @returns {Array<Object>} Lanes with their vertical bounds in content coordinates.
     */
    function layout(source) {
        let top = rulerHeight
        return source.map(lane => {
            const height = heightFor(lane.id)
            const row = Object.assign({}, lane, { top, height, bottom: top + height })
            top = row.bottom
            return row
        })
    }

    /**
     * Updates the height preference for the current editing session.
     * @param {string} id Track being resized.
     * @param {number} height Requested height in pixels.
     */
    function resize(id, height) {
        const nextHeight = Math.round(Math.max(36, Math.min(160, height)))
        if (nextHeight !== heightFor(id))
            customHeights = Object.assign(Object.create(null), customHeights, { [id]: nextHeight })
    }
}
