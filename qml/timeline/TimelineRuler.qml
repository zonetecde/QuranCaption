pragma ComponentBehavior: Bound

import QtQuick
import QtQuick.Controls
import "../components"

Rectangle {
    id: ruler
    objectName: "timelineRuler"

    required property AppTheme theme
    required property bool compact
    required property real scrollX
    required property real viewportWidth
    required property real viewportHeight
    required property int gutterWidth
    required property real pixelsPerSecond
    required property var markers
    required property var formatTime
    property real nextSubtitleStartUs: -1
    property real rangeInUs: -1
    property real rangeOutUs: -1
    readonly property real targetStep: Math.max(1, 84 / Math.max(1, pixelsPerSecond))
    readonly property real stepBase: Math.pow(10, Math.floor(Math.log10(targetStep)))
    readonly property real majorSeconds: stepBase * (targetStep <= stepBase ? 1
        : targetStep <= stepBase * 2 ? 2 : targetStep <= stepBase * 5 ? 5 : 10)
    readonly property real majorSpacing: majorSeconds * pixelsPerSecond
    readonly property int subdivisions: majorSpacing >= 600 ? 50 : majorSpacing >= 240 ? 20
        : majorSpacing >= 120 ? 10 : 5
    readonly property real tickSpacing: majorSpacing / subdivisions
    readonly property real firstTick: tickSpacing > 0 ? Math.max(0, Math.floor(scrollX / tickSpacing)) : 0

    signal markerActivated(real timeUs)

    height: compact ? 28 : 20
    color: Qt.tint(theme.panel, Qt.alpha(theme.bg, 0.18))
    gradient: Gradient {
        orientation: Gradient.Horizontal
        GradientStop { position: 0; color: ruler.color }
        GradientStop { position: 1; color: ruler.theme.surface }
    }

    component RulerMarker: Item {
        id: marker
        required property real timeUs
        required property string name
        property color markerColor: ruler.theme.accent
        width: 14
        height: ruler.height
        x: ruler.gutterWidth + timeUs * ruler.pixelsPerSecond / 1000000 - width / 2
        visible: timeUs >= 0 && x + width / 2 >= ruler.scrollX + ruler.gutterWidth
        Accessible.role: Accessible.StaticText
        Accessible.name: name

        Rectangle {
            anchors.horizontalCenter: parent.horizontalCenter
            anchors.bottom: parent.bottom
            anchors.bottomMargin: 2
            width: 7
            height: width
            rotation: 45
            color: marker.markerColor
        }

        TapHandler { onTapped: ruler.markerActivated(marker.timeUs) }
        HoverHandler { id: markerHover }
        ToolTip.visible: markerHover.hovered
        ToolTip.text: name
    }

    Rectangle {
        objectName: "timelineRangeHighlight"
        visible: ruler.rangeInUs >= 0 && ruler.rangeOutUs > ruler.rangeInUs
        x: ruler.gutterWidth + ruler.rangeInUs * ruler.pixelsPerSecond / 1000000
        width: Math.max(0, (ruler.rangeOutUs - ruler.rangeInUs) * ruler.pixelsPerSecond / 1000000)
        height: ruler.height
        color: ruler.theme.accent
        opacity: 0.24
    }

    Repeater {
        model: [ruler.rangeInUs, ruler.rangeOutUs]

        Rectangle {
            required property real modelData
            visible: modelData >= 0
            x: ruler.gutterWidth + modelData * ruler.pixelsPerSecond / 1000000
            width: 2
            height: ruler.height
            color: ruler.theme.accent
        }
    }

    Repeater {
        model: ruler.tickSpacing > 0 ? Math.ceil(Math.max(0, ruler.viewportWidth - ruler.gutterWidth)
            / ruler.tickSpacing) + 2 : 0
        Rectangle {
            id: tick
            required property int index
            readonly property real tickIndex: ruler.firstTick + index
            readonly property bool major: tickIndex % ruler.subdivisions === 0
            x: Math.round(ruler.gutterWidth + tickIndex * ruler.tickSpacing)
            y: ruler.height - height
            width: major ? 2 : 1
            height: major ? 12 : 8
            color: Qt.alpha(ruler.theme.secondaryText, major ? 0.24 : 0.12)

            Rectangle {
                y: tick.height
                width: 1
                height: Math.max(0, ruler.viewportHeight - ruler.height)
                color: tick.color
                opacity: tick.major ? 0.8 : 0.5
            }

            Label {
                x: tick.tickIndex === 0 ? 4 : -width / 2
                y: 1 - tick.y
                visible: tick.major
                text: visible ? ruler.formatTime(tick.tickIndex / ruler.subdivisions * ruler.majorSeconds * 1000000, false) : ""
                color: ruler.theme.secondaryText
                font.family: ruler.theme.monoFamily
                font.pixelSize: 11
                font.weight: Font.DemiBold
            }
        }
    }

    Repeater {
        model: ruler.markers

        RulerMarker {
            required property var modelData
            objectName: "timelineMarker-" + modelData.id
            timeUs: modelData.timeUs
            name: modelData.name
        }
    }

    RulerMarker {
        objectName: "nextSubtitleStartMarker"
        timeUs: ruler.nextSubtitleStartUs
        name: qsTrId("editor.subtitle.nextStartMarker")
        markerColor: ruler.theme.subtitleStart
    }

    Rectangle {
        x: ruler.scrollX
        width: ruler.gutterWidth
        height: ruler.height
        color: ruler.color
        border.color: ruler.theme.line
    }
}
