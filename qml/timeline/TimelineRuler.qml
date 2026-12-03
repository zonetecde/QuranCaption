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
    required property int gutterWidth
    required property real pixelsPerSecond
    required property var markers
    required property var formatTime
    property real nextSubtitleStartUs: -1
    property real rangeInUs: -1
    property real rangeOutUs: -1
    readonly property real firstTick: Math.max(0, Math.floor(scrollX / (pixelsPerSecond * 5)))

    signal markerActivated(real timeUs)

    height: compact ? 26 : 22
    color: theme.elevated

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
        model: Math.ceil(ruler.viewportWidth / (ruler.pixelsPerSecond * 5)) + 1
        Label {
            id: tick
            required property int index
            readonly property int seconds: (ruler.firstTick + index) * 5
            x: ruler.gutterWidth + 5 + seconds * ruler.pixelsPerSecond
            y: (ruler.height - height) / 2
            text: ruler.formatTime(seconds * 1000000, false)
            color: ruler.theme.muted
            font.family: "monospace"
            font.pixelSize: 11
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
    }
}
