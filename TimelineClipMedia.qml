pragma ComponentBehavior: Bound

import QtQuick

Item {
    id: mediaView
    clip: true

    required property var media
    required property string kind
    required property string assetId
    required property real sourceStartUs
    required property real sourceDurationUs
    required property real clipStartUs
    required property real clipEndUs
    required property real viewportStartUs
    required property real viewportEndUs
    required property real pixelsPerSecond
    required property color waveformColor
    required property bool inViewport
    property bool allowRequests: true

    readonly property real scalePx: pixelsPerSecond / 1000000
    readonly property real visibleStartUs: Math.max(clipStartUs, viewportStartUs)
    readonly property real visibleEndUs: Math.min(clipEndUs, viewportEndUs)
    readonly property bool onscreen: inViewport && visibleEndUs > visibleStartUs
    readonly property real stepUs: thumbnailStep()
    readonly property int firstTile: Math.max(0, Math.floor((visibleStartUs - clipStartUs) / stepUs))
    readonly property int lastTile: Math.min(firstTile + 31, Math.ceil((visibleEndUs - clipStartUs) / stepUs) - 1)
    readonly property var filmstrip: kind === "video" && onscreen ? visibleFrames() : []
    property var peaks: []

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

    /** Keeps a decoded waveform visible even if the source cache later evicts it. */
    function refreshWaveform() {
        if (media && kind === "audio" && onscreen && !peaks.length)
            peaks = media.waveform(assetId)
    }

    onPeaksChanged: waveform.requestPaint()
    onFilmstripChanged: requestPreviews.restart()
    onOnscreenChanged: {
        if (!onscreen)
            peaks = []
        requestPreviews.restart()
    }
    onAssetIdChanged: {
        peaks = []
        requestPreviews.restart()
    }
    onMediaChanged: {
        peaks = []
        requestPreviews.restart()
    }
    Component.onCompleted: requestPreviews.restart()

    Connections {
        target: mediaView.media
        /** Refreshes the visible waveform when decoded data arrives. */
        function onChanged() { mediaView.refreshWaveform() }
    }

    Timer {
        id: requestPreviews
        interval: 70
        onTriggered: {
            if (!mediaView.media || !mediaView.onscreen)
                return
            mediaView.refreshWaveform()
            if (!mediaView.allowRequests)
                return
            if (mediaView.kind === "audio" && !mediaView.peaks.length)
                mediaView.media.requestWaveform(mediaView.assetId)
            else if (mediaView.filmstrip.length)
                mediaView.media.requestThumbnails(mediaView.assetId, mediaView.filmstrip.map(frame => frame.timeUs))
        }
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

    Canvas {
        id: waveform
        objectName: "waveform-" + mediaView.assetId
        readonly property real sourceUs: mediaView.sourceStartUs + mediaView.visibleStartUs - mediaView.clipStartUs
        readonly property real binsPerPixel: mediaView.sourceDurationUs > 0 && mediaView.scalePx > 0
            ? mediaView.peaks.length / mediaView.sourceDurationUs / mediaView.scalePx : 0
        visible: mediaView.peaks.length > 0 && mediaView.onscreen
        x: (mediaView.visibleStartUs - mediaView.clipStartUs) * mediaView.scalePx
        width: Math.max(0, (mediaView.visibleEndUs - mediaView.visibleStartUs) * mediaView.scalePx)
        height: mediaView.height
        onWidthChanged: requestPaint()
        onHeightChanged: requestPaint()
        onSourceUsChanged: requestPaint()
        onBinsPerPixelChanged: requestPaint()
        onVisibleChanged: requestPaint()
        onPaint: {
            const ctx = getContext("2d")
            ctx.clearRect(0, 0, width, height)
            const values = mediaView.peaks
            if (!values.length || binsPerPixel <= 0)
                return
            const firstBin = sourceUs / mediaView.sourceDurationUs * values.length
            const center = height / 2
            ctx.fillStyle = mediaView.waveformColor
            for (let x = 0; x < width; x++) {
                const start = Math.max(0, Math.min(values.length - 1, Math.floor(firstBin + x * binsPerPixel)))
                const end = Math.min(values.length, Math.ceil(firstBin + (x + 1) * binsPerPixel))
                let peak = values[start] || 0
                for (let index = start + 1; index < end; index++)
                    peak = Math.max(peak, values[index])
                const half = Math.max(0.5, Math.min(1, peak) * (center - 1))
                ctx.fillRect(x, center - half, 1, half * 2)
            }
        }
    }
}
