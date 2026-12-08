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

    width: Math.max(3, TimelineGeometry.timeToPixels(clipEndUs - clipStartUs, pixelsPerSecond))
    radius: 4
    clip: true
    TimelineClipMedia {
        anchors.fill: parent
        anchors.margins: 2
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
        waveformColor: visual.theme.accent
        inViewport: visual.mediaInViewport
        allowRequests: visual.allowMediaRequests
    }

    Label {
        id: clipText
        anchors.top: parent.top
        anchors.topMargin: 1
        anchors.left: parent.left
        anchors.leftMargin: visual.labelMargin
        width: Math.max(0, Math.min(implicitWidth, visual.width - 2 * anchors.leftMargin))
        leftPadding: 3
        rightPadding: 3
        text: visual.assetName
        textFormat: Text.PlainText
        font.pixelSize: 11
        color: visual.theme.text
        elide: Text.ElideRight
        background: Rectangle { color: Qt.rgba(0.04, 0.06, 0.08, 0.7); radius: 2 }
    }
}
