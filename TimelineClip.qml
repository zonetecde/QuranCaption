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
    required property int editEdge
    required property real offsetUs
    required property Item pointerRegion
    required property real pointerBoundaryX
    required property int gutterWidth
    required property real pixelsPerSecond

    signal selectedByUser()
    signal contextRequested(point scenePosition)
    signal draftChanged(int edge, real deltaUs)
    signal editCommitted(int edge, real deltaUs, real contentY)

    readonly property real startUs: editEdge <= 0 ? Math.max(0, clipData.inUs + offsetUs) : clipData.inUs
    readonly property real endUs: editEdge >= 0 ? clipData.outUs + offsetUs : clipData.outUs
    readonly property real handleWidth: Math.min(width * 0.24, compact ? 20 : 10)

    objectName: "timelineClip-" + clipData.id
    x: gutterWidth + startUs * pixelsPerSecond / 1000000
    y: 3
    width: Math.max(3, (endUs - startUs) * pixelsPerSecond / 1000000)
    radius: 4
    clip: true
    color: kind === "video" ? Qt.darker(theme.accent, 2.45) : theme.elevated
    border.color: selected ? theme.accent : theme.muted
    border.width: selected ? 2 : 1
    Accessible.role: Accessible.Button
    Accessible.name: clipText.text
    Accessible.onPressAction: clipView.selectedByUser()

    component ClipGesture: MouseArea {
        id: gesture

        required property int edge
        property point pressPoint
        property real dragScale: 1
        property var bounds
        property bool moved: false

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
            return Math.min(bounds.maxUs ?? timeUs, Math.max(bounds.minUs ?? timeUs, timeUs + deltaUs)) - timeUs
        }

        onPressed: mouse => {
            const point = mapToItem(clipView.pointerRegion, mouse.x, mouse.y)
            if (point.x < clipView.pointerBoundaryX) {
                mouse.accepted = false
                return
            }
            clipView.selectedByUser()
            moved = false
            if (mouse.button !== Qt.LeftButton)
                return
            if (edge !== 0)
                bounds = clipView.store.trimBounds(clipView.clipData.id, edge < 0)
            pressPoint = point
            dragScale = clipView.pixelsPerSecond
        }

        onPositionChanged: mouse => {
            if (!(pressedButtons & Qt.LeftButton))
                return
            const point = mapToItem(clipView.pointerRegion, mouse.x, mouse.y)
            const delta = point.x - pressPoint.x
            const distance = edge === 0 ? Math.hypot(delta, point.y - pressPoint.y) : Math.abs(delta)
            moved = moved || distance >= 6
            if (moved)
                clipView.draftChanged(edge, deltaAt(point.x))
        }

        onReleased: mouse => {
            if (mouse.button !== Qt.LeftButton || !moved)
                return
            const point = mapToItem(clipView.pointerRegion, mouse.x, mouse.y)
            const deltaUs = deltaAt(point.x)
            clipView.draftChanged(edge, 0)
            if (edge === 0 || deltaUs !== 0)
                clipView.editCommitted(edge, deltaUs, point.y)
        }
        onCanceled: clipView.draftChanged(edge, 0)

        onClicked: mouse => {
            if (mouse.button === Qt.RightButton)
                clipView.contextRequested(mapToItem(null, mouse.x, mouse.y))
        }
        onPressAndHold: mouse => {
            if (mouse.button === Qt.LeftButton && !moved)
                clipView.contextRequested(mapToItem(null, mouse.x, mouse.y))
        }
    }

    Label {
        id: clipText
        anchors.fill: parent
        anchors.leftMargin: clipView.handleWidth + 2
        anchors.rightMargin: clipView.handleWidth + 2
        text: clipView.assetName
        verticalAlignment: Text.AlignVCenter
        color: clipView.theme.text
        elide: Text.ElideRight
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
