import QtQuick

WheelHandler {
    required property var timeline
    target: null
    acceptedDevices: PointerDevice.Mouse | PointerDevice.TouchPad
    acceptedModifiers: Qt.ControlModifier
    onWheel: event => {
        const delta = event.angleDelta.y || event.pixelDelta.y
        if (delta) {
            const anchor = timeline.mapFromItem(null, point.scenePosition.x, point.scenePosition.y)
            timeline.navigation.zoomTimeline(delta > 0 ? 1.25 : 0.8, anchor.x)
        }
    }
}
