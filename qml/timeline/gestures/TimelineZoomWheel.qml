import QtQuick

WheelHandler {
    id: zoomWheel
    required property var timeline
    target: null
    acceptedModifiers: Qt.ControlModifier
    onWheel: event => {
        const delta = event.angleDelta.y || event.pixelDelta.y
        if (delta)
            timeline.navigation.zoomTimeline(delta > 0 ? 1.25 : 0.8, zoomWheel.point.position.x)
    }
}
