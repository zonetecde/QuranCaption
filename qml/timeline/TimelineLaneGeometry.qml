pragma ComponentBehavior: Bound

import QtQuick

QtObject {
    required property string projectId
    required property int defaultHeight
    required property var committedLanes
    required property var previewLanes
    required property real pictureAvailable
    required property real audioAvailable
    required property bool autoSplit
    property var customHeights: Object.create(null)
    onProjectIdChanged: customHeights = Object.create(null)

    readonly property var baseHeights: {
        const heights = { picture: 0, audio: 0 }
        for (const lane of committedLanes)
            heights[lane.kind === "audio" ? "audio" : "picture"] += preferredHeight(lane.id)
        return heights
    }
    readonly property real pictureScale: Math.max(1, pictureAvailable / Math.max(1, baseHeights.picture))
    readonly property real audioScale: Math.max(1, audioAvailable / Math.max(1, baseHeights.audio))
    readonly property var lanes: layout(committedLanes)
    readonly property var visualLanes: previewLanes === committedLanes ? lanes : layout(previewLanes)

    /**
     * Resolves the unscaled height preference by track ID.
     * @param {string} id Track ID, or an empty string for a placeholder.
     * @returns {number} The lane height in pixels.
     */
    function preferredHeight(id) {
        return customHeights[id] ?? defaultHeight
    }

    /**
     * Assigns the bounds used by painting, targeting and scrolling.
     * @param {Array<Object>} source Lanes in timeline order.
     * @returns {Array<Object>} Lanes with their vertical bounds inside their scroll group.
     */
    function layout(source) {
        let pictureTop = 0
        let audioTop = 0
        return source.map(lane => {
            const audio = lane.kind === "audio"
            const baseTop = audio ? audioTop : pictureTop
            const baseBottom = baseTop + preferredHeight(lane.id)
            const scale = audio ? audioScale : pictureScale
            const top = Math.round(baseTop * scale)
            const bottom = Math.round(baseBottom * scale)
            const row = Object.assign({}, lane, { top, height: bottom - top, bottom })
            if (audio)
                audioTop = baseBottom
            else
                pictureTop = baseBottom
            return row
        })
    }

    /**
     * Converts a requested screen height back into an unscaled preference.
     * @param {string} id Track being resized.
     * @param {string} kind Track kind.
     * @param {number} height Requested height in pixels.
     */
    function resize(id, kind, height) {
        const audio = kind === "audio"
        const totalAvailable = pictureAvailable + audioAvailable
        const totalBase = baseHeights.picture + baseHeights.audio
        const fitsTogether = autoSplit && totalAvailable >= totalBase
        const available = fitsTogether ? totalAvailable : (audio ? audioAvailable : pictureAvailable)
        const otherHeights = (fitsTogether ? totalBase : (audio ? baseHeights.audio : baseHeights.picture)) - preferredHeight(id)
        const remaining = available - height
        // When the pane has spare space, the resized track gets its share after the other rows are scaled.
        const base = otherHeights > 0 && remaining > otherHeights ? height * otherHeights / remaining : height
        const nextHeight = Math.max(36, Math.min(160, base))
        if (nextHeight !== preferredHeight(id))
            customHeights = Object.assign(Object.create(null), customHeights, { [id]: nextHeight })
    }
}
