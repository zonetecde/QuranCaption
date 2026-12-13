pragma ComponentBehavior: Bound

import QtQuick
import QtQuick.Controls
import "../TimelineGeometry.js" as TimelineGeometry
import "../../subtitles/SubtitleReview.js" as SubtitleReview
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
    property string quranFont
    property real wordStripSpace: 0
    property bool reviewResolved: false
    readonly property bool quranContent: clipData.content?.kind === "quranFragment" || clipData.content?.kind === "presetFormula"
    readonly property string pendingIssue: reviewResolved ? "" : clipData.reviewIssue ?? ""
    readonly property color typeColor: kind === "audio" ? theme.timelineAudio
        : kind === "subtitle" ? SubtitleReview.issueColor(pendingIssue, theme) : theme.timelineVideo
    property color titleColor: pendingIssue ? Qt.darker(typeColor, 2.5) : Qt.tint(theme.panel, Qt.alpha(typeColor, kind === "video" ? 0.6 : 0.4))
    property color outlineColor: pendingIssue ? typeColor : Qt.tint(theme.panel, Qt.alpha(typeColor, kind === "video" ? 0.8 : 0.7))

    component ReviewFade: Behavior {
        enabled: visual.kind === "subtitle"
        ColorAnimation { duration: 200; easing.type: Easing.InOutQuad }
    }
    ReviewFade on titleColor {}
    ReviewFade on outlineColor {}

    width: Math.max(3, TimelineGeometry.timeToPixels(clipEndUs - clipStartUs, pixelsPerSecond))
    radius: 6
    clip: true
    color: titleColor
    border.color: highlighted ? theme.accent : outlineColor
    border.width: highlighted ? 2 : 1

    TimelineClipMedia {
        anchors.top: parent.top
        anchors.left: parent.left
        anchors.right: parent.right
        anchors.bottom: parent.bottom
        anchors.bottomMargin: 2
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
        objectName: "clipTitle"
        anchors.bottom: parent.bottom
        anchors.bottomMargin: 2 + Math.max(visual.wordStripSpace, historyBand.visible ? historyBand.height : 0)
        anchors.left: parent.left
        anchors.right: parent.right
        anchors.leftMargin: Math.min(2, visual.width / 2)
        anchors.rightMargin: anchors.leftMargin
        height: visual.kind === "subtitle" ? Math.max(0, visual.height - 2 * anchors.bottomMargin)
            : Math.min(17, visual.height)
        leftPadding: Math.min(width / 4, visual.labelMargin)
        rightPadding: leftPadding
        text: visual.assetName
        textFormat: Text.PlainText
        font.family: visual.kind === "subtitle" && visual.quranFont ? visual.quranFont : Qt.application.font.family
        font.pixelSize: visual.quranContent ? 19 : 12
        font.weight: visual.quranContent ? Font.Normal : Font.Medium
        fontSizeMode: visual.quranContent ? Text.VerticalFit : Text.FixedSize
        minimumPixelSize: 8
        color: visual.theme.text
        Binding on horizontalAlignment {
            when: visual.kind === "subtitle" && (visual.quranContent || /[\u0600-\u06ff\u0750-\u077f\u0870-\u08ff\ufb50-\ufdff\ufe70-\ufefc]/.test(clipText.text))
            value: Text.AlignHCenter
        }
        verticalAlignment: Text.AlignVCenter
        elide: Text.ElideRight
        background: Rectangle { color: visual.kind === "subtitle" ? "transparent" : Qt.alpha(visual.theme.bg, 0.7) }
    }
    Rectangle {
        id: historyBand
        objectName: "reviewHistoryBand"
        visible: visual.reviewResolved && Boolean(visual.clipData.reviewIssue)
        anchors.bottom: parent.bottom
        anchors.left: parent.left
        anchors.right: parent.right
        anchors.margins: visual.border.width
        height: 4
        color: SubtitleReview.issueColor(visual.clipData.reviewIssue, visual.theme)
        opacity: 0.88
    }
}
