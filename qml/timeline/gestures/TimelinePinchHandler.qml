import QtQuick

PinchHandler {
    required property var timeline
    target: null
    acceptedDevices: PointerDevice.TouchScreen | PointerDevice.TouchPad
    property real initialZoom: 1
    property real anchorUs: 0
    readonly property real viewportX: timeline.mapFromItem(null,
        centroid.scenePosition.x, centroid.scenePosition.y).x

    onActiveChanged: {
        if (active) {
            timeline.cancelFlick()
            initialZoom = timeline.zoomLevel
            const x = Math.max(timeline.gutterWidth, Math.min(timeline.width, viewportX))
            anchorUs = timeline.timeAt(timeline.contentX + x)
        }
    }
    onUpdated: {
        if (active)
            timeline.navigation.setZoomAt(initialZoom * activeScale, anchorUs, viewportX)
    }
}
