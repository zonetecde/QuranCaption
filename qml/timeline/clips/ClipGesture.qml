pragma ComponentBehavior: Bound

import QtQuick

MouseArea {
    id: gesture

    required property var clipView
    required property int edge
    property point pressPoint
    property real dragScale: 1
    property var bounds
    property bool moved: false
    property bool toggling: false
    property bool holdingMenu: false

    acceptedButtons: Qt.LeftButton | Qt.RightButton
    preventStealing: true
    cursorShape: edge === 0 ? (pressed ? Qt.ClosedHandCursor : Qt.OpenHandCursor) : Qt.SizeHorCursor

    /**
     * Bounds the preview and release to the same source range.
     * @param {number} contentX Pointer coordinate in the timeline.
     * @returns {number} The permitted displacement in microseconds.
     */
    function deltaAt(contentX) {
        const deltaUs = Math.round((contentX - pressPoint.x) * 1000000 / dragScale)
        if (edge === 0)
            return Math.max(-clipView.clipData.inUs, deltaUs)
        const timeUs = edge < 0 ? clipView.clipData.inUs : clipView.clipData.outUs
        const minimum = bounds?.minUs ?? timeUs
        const maximum = bounds?.maxUs ?? timeUs
        const target = Math.min(maximum, Math.max(minimum, timeUs + deltaUs))
        const snapped = clipView.snapEdge ? clipView.snapEdge(target, bounds?.clipIds || [clipView.clipData.id],
            minimum, maximum) : target
        return snapped - timeUs
    }

    onPressed: mouse => {
        const point = mapToItem(clipView.pointerRegion, mouse.x, mouse.y)
        if (point.x < clipView.pointerBoundaryX) {
            mouse.accepted = false
            return
        }
        toggling = mouse.button === Qt.LeftButton && Boolean(mouse.modifiers & Qt.ControlModifier)
        clipView.selectedByUser(toggling, true)
        moved = false
        holdingMenu = false
        if (mouse.button !== Qt.LeftButton || toggling)
            return
        if (edge !== 0)
            bounds = clipView.store.trimBounds(clipView.clipData.id, edge < 0, clipView.selectionIds)
        pressPoint = point
        dragScale = clipView.pixelsPerSecond
    }

    onPositionChanged: mouse => {
        if (holdingMenu || toggling || !(pressedButtons & Qt.LeftButton))
            return
        const point = mapToItem(clipView.pointerRegion, mouse.x, mouse.y)
        const delta = point.x - pressPoint.x
        const distance = edge === 0 ? Math.hypot(delta, point.y - pressPoint.y) : Math.abs(delta)
        moved = moved || distance >= 6
        if (moved) {
            const clipIds = edge === 0 ? [] : (bounds?.clipIds || [clipView.clipData.id])
            clipView.draftChanged(edge, deltaAt(point.x), point, Math.abs(point.y - pressPoint.y) >= 6, clipIds)
        }
    }

    onReleased: mouse => {
        if (holdingMenu || mouse.button !== Qt.LeftButton || !moved)
            return
        const point = mapToItem(clipView.pointerRegion, mouse.x, mouse.y)
        const deltaUs = deltaAt(point.x)
        if (edge === 0) {
            clipView.editCommitted(edge, deltaUs, point, Math.abs(point.y - pressPoint.y) >= 6)
        } else {
            clipView.draftFinished()
            if (deltaUs !== 0)
                clipView.editCommitted(edge, deltaUs, point, false)
        }
    }
    onCanceled: clipView.draftFinished()

    onClicked: mouse => {
        if (mouse.button === Qt.RightButton)
            clipView.contextRequested(mapToItem(null, mouse.x, mouse.y))
        else if (!toggling && !moved && !holdingMenu) {
            clipView.selectedByUser(false, false)
            clipView.inspectSelection = mouse.source !== Qt.MouseEventNotSynthesized
        }
    }
    onPressAndHold: mouse => {
        if (mouse.button === Qt.LeftButton && !moved && !toggling) {
            holdingMenu = true
            clipView.contextRequested(mapToItem(null, mouse.x, mouse.y))
        }
    }
}
