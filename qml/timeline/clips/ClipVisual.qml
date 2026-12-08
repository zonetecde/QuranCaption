pragma ComponentBehavior: Bound

import QtQuick
import QtQuick.Controls
import "../TimelineGeometry.js" as TimelineGeometry
import ".."
Rectangle {
    id: visual

    required property var clipData
    required property string assetName
    required property string kind
    required property var theme
    required property real pixelsPerSecond
    required property var timelineMedia
    required property real sourceDurationUs
    required property real viewportStartUs
    required property real viewportEndUs
    required property real clipStartUs
    required property real clipEndUs
    required property real sourceStartUs
    required property bool mediaInViewport
    required property real labelMargin
    property bool allowMediaRequests: true
    property bool highlighted: false
    readonly property color typeColor: kind === "audio" ? theme.timelineAudio
        : kind === "subtitle" ? theme.timelineSubtitle : theme.timelineVideo
    readonly property color titleColor: Qt.darker(typeColor, 2.5)

    width: Math.max(3, TimelineGeometry.timeToPixels(clipEndUs - clipStartUs, pixelsPerSecond))
    radius: 3
    clip: true
    color: kind === "subtitle" ? titleColor : Qt.darker(titleColor, 1.35)
    border.color: highlighted ? theme.accent : Qt.darker(typeColor, 1.8)
    border.width: highlighted ? 2 : 1

    TimelineClipMedia {
        anchors.top: parent.top
        anchors.left: parent.left
        anchors.right: parent.right
        anchors.bottom: clipText.top
        anchors.topMargin: 2
        anchors.leftMargin: clipText.anchors.leftMargin
        anchors.rightMargin: anchors.leftMargin
        media: visual.timelineMedia
        kind: visual.kind
        assetId: visual.clipData.assetId || ""
        sourceDurationUs: visual.sourceDurationUs
        sourceStartUs: visual.sourceStartUs
        clipStartUs: visual.clipStartUs
        clipEndUs: visual.clipEndUs
        viewportStartUs: visual.viewportStartUs
        viewportEndUs: visual.viewportEndUs
        pixelsPerSecond: visual.pixelsPerSecond
        waveformColor: visual.typeColor
        inViewport: visual.mediaInViewport
        allowRequests: visual.allowMediaRequests
    }

    Label {
        id: clipText
        anchors.bottom: parent.bottom
        anchors.bottomMargin: 2
        anchors.left: parent.left
        anchors.right: parent.right
        anchors.leftMargin: Math.min(2, visual.width / 2)
        anchors.rightMargin: anchors.leftMargin
        height: visual.kind === "subtitle" ? Math.max(0, visual.height - 4) : Math.min(17, visual.height)
        leftPadding: Math.min(width / 4, visual.labelMargin)
        rightPadding: leftPadding
        text: visual.assetName
        textFormat: Text.PlainText
        font.pixelSize: 11
        font.weight: Font.Medium
        color: visual.theme.text
        verticalAlignment: Text.AlignVCenter
        elide: Text.ElideRight
        background: Rectangle { color: visual.titleColor }
    }
}
