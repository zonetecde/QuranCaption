pragma ComponentBehavior: Bound

import QtQuick
Item {
    id: mediaView

    required property var media
    required property string assetId
    required property real scalePx
    required property real sourceStartUs
    required property real sourceDurationUs
    required property real clipStartUs
    required property real clipEndUs
    required property real visibleStartUs
    required property real visibleEndUs
    required property bool onscreen
    readonly property real stepUs: thumbnailStep()
    readonly property int firstTile: Math.max(0, Math.floor((visibleStartUs - clipStartUs) / stepUs))
    readonly property int lastTile: Math.min(firstTile + 31, Math.ceil((visibleEndUs - clipStartUs) / stepUs) - 1)
    readonly property var filmstrip: onscreen ? visibleFrames() : []

    /**
     * Converts a tile width to QC's stable 1/2/5 time step.
     * @returns {number} The time between tiles in microseconds.
     */
    function thumbnailStep() {
        const desired = Math.max(1, Math.max(42, height * 16 / 9) / Math.max(scalePx, 0.000001))
        const decade = Math.pow(10, Math.floor(Math.log10(desired)))
        const fraction = desired / decade
        return decade * (fraction <= 1 ? 1 : fraction <= 2 ? 2 : fraction <= 5 ? 5 : 10)
    }

    /**
     * Samples the center of each visible strip cell, using QC's stable 1/2/5 step.
     * @returns {Array<Object>} Tile positions, widths and source timestamps.
     */
    function visibleFrames() {
        if (!media || sourceDurationUs <= 0 || scalePx <= 0)
            return []
        const frames = []
        for (let index = firstTile; index <= lastTile; index++) {
            const offset = index * stepUs
            const duration = Math.min(stepUs, clipEndUs - clipStartUs - offset)
            const timeUs = Math.max(0, Math.min(sourceDurationUs - 1,
                Math.round(sourceStartUs + offset + duration / 2)))
            frames.push({ left: offset * scalePx, width: duration * scalePx + 1, timeUs })
        }
        return frames
    }

    Repeater {
        model: mediaView.filmstrip
        Image {
            id: tile
            required property var modelData
            objectName: "thumbnail-" + mediaView.assetId
            x: modelData.left
            width: Math.max(1, modelData.width)
            height: mediaView.height
            fillMode: Image.PreserveAspectCrop
            asynchronous: true
            autoTransform: true
            sourceSize: Qt.size(160, 90)
            readonly property url cachedSource: {
                const backend = mediaView.media
                if (!backend)
                    return ""
                const revision = backend.revision
                return backend.thumbnail(mediaView.assetId, tile.modelData.timeUs)
            }
            onCachedSourceChanged: {
                if (String(cachedSource))
                    source = cachedSource
            }
            Component.onCompleted: {
                if (String(cachedSource))
                    source = cachedSource
            }
        }
    }
}
