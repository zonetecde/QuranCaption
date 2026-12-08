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
    color: kind === "video" ? Qt.darker(theme.accent, 2.45) : kind === "subtitle" ? theme.panel : theme.elevated
    border.color: selected ? theme.accent : theme.muted
    border.width: selected ? 2 : 1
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
            clipView: clip
            required property int modelData
            objectName: (edge < 0 ? "trimStart-" : "trimEnd-") + clip.clipData.id
            x: edge < 0 ? 0 : clip.width - width
            height: clip.height
            width: clip.handleWidth
            edge: modelData

            Rectangle {
                anchors.centerIn: parent
                width: 2
                height: parent.height / 3
                color: clip.theme.secondaryText
            }
        }
    }
}
