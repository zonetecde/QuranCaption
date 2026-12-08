pragma ComponentBehavior: Bound

import QtQuick
import "clips"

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
    readonly property var filmstrip: thumbnails.filmstrip
    property var peaks: []

    /** Keeps a decoded waveform visible even if the source cache later evicts it. */
    function refreshWaveform() {
        if (media && kind === "audio" && onscreen && !peaks.length)
            peaks = media.waveform(assetId)
    }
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
    ClipThumbnails {
        id: thumbnails
        anchors.fill: parent
        media: mediaView.media
        assetId: mediaView.assetId
        scalePx: mediaView.scalePx
        sourceStartUs: mediaView.sourceStartUs
        sourceDurationUs: mediaView.sourceDurationUs
        clipStartUs: mediaView.clipStartUs
        clipEndUs: mediaView.clipEndUs
        visibleStartUs: mediaView.visibleStartUs
        visibleEndUs: mediaView.visibleEndUs
        onscreen: mediaView.kind === "video" && mediaView.onscreen
    }

    ClipWaveform {
        assetId: mediaView.assetId
        peaks: mediaView.peaks
        sourceDurationUs: mediaView.sourceDurationUs
        sourceUs: mediaView.sourceStartUs + mediaView.visibleStartUs - mediaView.clipStartUs
        scalePx: mediaView.scalePx
        waveformColor: mediaView.waveformColor
        visible: mediaView.peaks.length > 0 && mediaView.onscreen
        x: (mediaView.visibleStartUs - mediaView.clipStartUs) * mediaView.scalePx
        width: Math.max(0, (mediaView.visibleEndUs - mediaView.visibleStartUs) * mediaView.scalePx)
        height: mediaView.height
    }
}
