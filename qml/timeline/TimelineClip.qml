pragma ComponentBehavior: Bound

import QtQuick
import QtQuick.Controls

Rectangle {
    id: clipView

    required property var clipData
    required property string assetName
    required property string kind
    required property var theme
    required property var store
    required property bool compact
    required property bool selected
    required property var selectionIds
    required property int editEdge
    required property real offsetUs
    required property Item pointerRegion
    required property real pointerBoundaryX
    required property int gutterWidth
    required property real pixelsPerSecond
    required property var timelineMedia
    required property real sourceDurationUs
    required property real viewportStartUs
    required property real viewportEndUs
    required property bool inViewport
    property var snapEdge: null

    signal selectedByUser(bool additive, bool preserve)
    signal contextRequested(point scenePosition)
    signal draftChanged(int edge, real deltaUs, point contentPosition, bool movedVertically, var clipIds)
    signal draftFinished()
    signal editCommitted(int edge, real deltaUs, point contentPosition, bool movedVertically)

    readonly property real startUs: editEdge <= 0 ? Math.max(0, clipData.inUs + offsetUs) : clipData.inUs
    readonly property real endUs: editEdge >= 0 ? clipData.outUs + offsetUs : clipData.outUs
    readonly property real handleWidth: Math.min(width * 0.24, compact ? 20 : 10)

    objectName: "timelineClip-" + clipData.id
    x: gutterWidth + startUs * pixelsPerSecond / 1000000
    y: 3
    width: Math.max(3, (endUs - startUs) * pixelsPerSecond / 1000000)
    radius: 4
    clip: true
    color: kind === "video" ? Qt.darker(theme.accent, 2.45) : kind === "subtitle" ? theme.panel : theme.elevated
    border.color: selected ? theme.accent : theme.muted
    border.width: selected ? 2 : 1
    Accessible.role: Accessible.Button
    Accessible.name: clipText.text
    Accessible.onPressAction: clipView.selectedByUser(false, false)

    component ClipGesture: MouseArea {
        id: gesture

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
            else if (!toggling && !moved && !holdingMenu)
                clipView.selectedByUser(false, false)
        }
        onPressAndHold: mouse => {
            if (mouse.button === Qt.LeftButton && !moved && !toggling) {
                holdingMenu = true
                clipView.contextRequested(mapToItem(null, mouse.x, mouse.y))
            }
        }
    }

    TimelineClipMedia {
        anchors.fill: parent
        anchors.margins: 2
        media: clipView.timelineMedia
        kind: clipView.kind
        assetId: clipView.clipData.assetId || ""
        sourceDurationUs: clipView.sourceDurationUs
        sourceStartUs: (clipView.clipData.sourceInUs || 0) + clipView.startUs - clipView.clipData.inUs
        clipStartUs: clipView.startUs
        clipEndUs: clipView.endUs
        viewportStartUs: clipView.viewportStartUs
        viewportEndUs: clipView.viewportEndUs
        pixelsPerSecond: clipView.pixelsPerSecond
        waveformColor: clipView.theme.accent
        inViewport: clipView.kind !== "subtitle" && clipView.inViewport && clipView.opacity > 0
    }

    Label {
        id: clipText
        anchors.top: parent.top
        anchors.topMargin: 1
        anchors.left: parent.left
        anchors.leftMargin: clipView.handleWidth + 2
        width: Math.max(0, Math.min(implicitWidth, clipView.width - 2 * anchors.leftMargin))
        leftPadding: 3
        rightPadding: 3
        text: clipView.assetName
        textFormat: Text.PlainText
        font.pixelSize: 11
        color: clipView.theme.text
        elide: Text.ElideRight
        background: Rectangle { color: Qt.rgba(0.04, 0.06, 0.08, 0.7); radius: 2 }
    }

    ClipGesture {
        objectName: "moveClip-" + clipView.clipData.id
        anchors.fill: parent
        anchors.leftMargin: clipView.handleWidth
        anchors.rightMargin: clipView.handleWidth
        edge: 0
    }

    Repeater {
        model: [-1, 1]
        ClipGesture {
            required property int modelData
            objectName: (edge < 0 ? "trimStart-" : "trimEnd-") + clipView.clipData.id
            x: edge < 0 ? 0 : clipView.width - width
            height: clipView.height
            width: clipView.handleWidth
            edge: modelData

            Rectangle {
                anchors.centerIn: parent
                width: 2
                height: parent.height / 3
                color: clipView.theme.secondaryText
            }
        }
    }
}
