pragma ComponentBehavior: Bound

import QtQuick
import "TimelineGeometry.js" as TimelineGeometry
import "clips"

ClipVisual {
    id: clip
    required property var store
    required property bool compact
    required property bool selected
    required property var selectionIds
    required property int editEdge
    required property real offsetUs
    required property Item pointerRegion
    required property real pointerBoundaryX
    required property int gutterWidth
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
    x: gutterWidth + TimelineGeometry.timeToPixels(startUs, pixelsPerSecond)
    y: 3
    clipStartUs: startUs
    clipEndUs: endUs
    sourceStartUs: (clipData.sourceInUs || 0) + startUs - clipData.inUs
    mediaInViewport: kind !== "subtitle" && inViewport && opacity > 0
    labelMargin: handleWidth + 2
    highlighted: selected
    Accessible.role: Accessible.Button
    Accessible.name: assetName
    Accessible.onPressAction: clip.selectedByUser(false, false)

    ClipGesture {
        clipView: clip
        objectName: "moveClip-" + clip.clipData.id
        anchors.fill: parent
        anchors.leftMargin: clip.handleWidth
        anchors.rightMargin: clip.handleWidth
        edge: 0
    }

    Repeater {
        model: [-1, 1]
        ClipGesture {
            id: trimEdge
            clipView: clip
            required property int modelData
            readonly property bool activeTrim: Boolean(pressedButtons & Qt.LeftButton) && !toggling && !holdingMenu
            objectName: (edge < 0 ? "trimStart-" : "trimEnd-") + clip.clipData.id
            x: edge < 0 ? 0 : clip.width - width
            height: clip.height
            width: clip.handleWidth
            edge: modelData

            HoverHandler {
                id: trimHover
                acceptedDevices: PointerDevice.Mouse | PointerDevice.TouchPad | PointerDevice.Stylus
            }

            Rectangle {
                objectName: "trimIndicator"
                visible: trimHover.hovered || trimEdge.activeTrim
                x: trimEdge.edge < 0 ? 0 : trimEdge.width - width
                anchors.verticalCenter: parent.verticalCenter
                width: Math.min(trimEdge.width, trimEdge.activeTrim ? 3 : 2)
                height: Math.max(0, trimEdge.height - 6)
                color: clip.theme.text
                opacity: trimEdge.activeTrim ? 1 : 0.8
            }
        }
    }
}
