pragma ComponentBehavior: Bound

import QtQuick
Canvas {
    id: waveform

    required property string assetId
    required property var peaks
    required property real sourceDurationUs
    required property real sourceUs
    required property real scalePx
    required property color waveformColor

    onPeaksChanged: requestPaint()
    objectName: "waveform-" + assetId
    readonly property real binsPerPixel: sourceDurationUs > 0 && scalePx > 0
        ? peaks.length / sourceDurationUs / scalePx : 0
    onWidthChanged: requestPaint()
    onHeightChanged: requestPaint()
    onSourceUsChanged: requestPaint()
    onBinsPerPixelChanged: requestPaint()
    onVisibleChanged: requestPaint()
    onPaint: {
        const ctx = getContext("2d")
        ctx.clearRect(0, 0, width, height)
        const values = peaks
        if (!values.length || binsPerPixel <= 0)
            return
        const firstBin = sourceUs / sourceDurationUs * values.length
        const center = height / 2
        ctx.fillStyle = waveformColor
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
