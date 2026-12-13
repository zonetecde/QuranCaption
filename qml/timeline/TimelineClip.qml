pragma ComponentBehavior: Bound

import QtQuick
import "TimelineGeometry.js" as TimelineGeometry
import "../subtitles/SubtitleReview.js" as SubtitleReview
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
    property bool inspectSelection: false
    property bool quranTrack: false
    property var trimAudio: null
    readonly property bool hovered: hover.hovered && inViewport && opacity > 0
        && mapToItem(pointerRegion, hover.point.position.x, hover.point.position.y).x >= pointerBoundaryX
    readonly property bool singlySelected: selectionIds.length === 1 && selectionIds[0] === clipData.id
    onSinglySelectedChanged: if (!singlySelected) inspectSelection = false

    signal selectedByUser(bool additive, bool preserve)
    signal contextRequested(point scenePosition)
    signal draftChanged(int edge, real deltaUs, point contentPosition, bool movedVertically, var clipIds)
    signal draftFinished()
    signal editCommitted(int edge, real deltaUs, point contentPosition, bool movedVertically)

    readonly property real startUs: editEdge > 0 ? clipData.inUs : trimAudio
        ? (offsetUs > 0 ? Math.max(clipData.inUs, trimAudio.inUs + offsetUs) : clipData.inUs)
        : Math.max(0, clipData.inUs + offsetUs)
    readonly property real endUs: editEdge < 0 ? clipData.outUs : trimAudio
        ? (offsetUs < 0 ? Math.min(clipData.outUs, trimAudio.outUs + offsetUs) : clipData.outUs)
        : clipData.outUs + offsetUs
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
    border.color: selected || (hovered && !pendingIssue) ? theme.accent : outlineColor
    wordStripSpace: wordStrip.height
    Accessible.role: Accessible.Button
    Accessible.name: assetName
    Accessible.description: reviewResolved && clipData.reviewIssue
        ? qsTrId("segmentation.issue.reviewed").arg(SubtitleReview.issueLabel(clipData.reviewIssue))
        : SubtitleReview.issueLabel(clipData.reviewIssue)
    Accessible.onPressAction: {
        clip.selectedByUser(false, false)
        clip.inspectSelection = true
    }

    HoverHandler {
        id: hover
        acceptedDevices: PointerDevice.Mouse | PointerDevice.TouchPad | PointerDevice.Stylus
    }
    Loader {
        id: wordStrip
        objectName: "clipWordStrip"
        y: 2
        width: clip.width
        readonly property bool hasTimedWords: clip.quranTrack && Boolean(clip.clipData.words?.length)
        height: hasTimedWords ? Math.min(20, Math.max(0, Math.floor((clip.height - 4) / 4))) : 0
        readonly property bool inspecting: hasTimedWords && !clip.offsetUs && clip.inViewport
            && (clip.hovered || (clip.singlySelected && clip.inspectSelection))
        opacity: inspecting ? 1 : 0
        active: inspecting || opacity > 0
        Behavior on opacity { NumberAnimation { duration: 200; easing.type: Easing.OutQuad } }
        sourceComponent: ClipWordTimings {
            clipData: clip.clipData
            store: clip.store
            theme: clip.theme
            quranFont: clip.quranFont
            pixelsPerSecond: clip.pixelsPerSecond
        }
    }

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
