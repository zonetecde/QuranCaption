pragma ComponentBehavior: Bound
import QtQuick

DragHandler {
    id: drag
    property bool dismissed: false
    signal moved(point scenePosition)
    signal dropped(point scenePosition)
    signal dragCanceled()
    target: null
    cursorShape: dismissed ? Qt.ArrowCursor : Qt.ClosedHandCursor
    readonly property Shortcut cancelShortcut: Shortcut {
        sequence: "Escape"
        enabled: drag.active && !drag.dismissed
        onActivated: {
            drag.dismissed = true
            drag.dragCanceled()
        }
    }
    onCentroidChanged: { if (active && !dismissed) moved(centroid.scenePosition) }
    onGrabChanged: (transition, eventPoint) => {
        if (transition === PointerDevice.GrabExclusive) {
            dismissed = false
            moved(eventPoint.scenePosition)
        } else if (transition === PointerDevice.UngrabExclusive && !dismissed) {
            dropped(eventPoint.scenePosition)
        } else if (transition === PointerDevice.CancelGrabExclusive && !dismissed) {
            dragCanceled()
        }
    }
}
