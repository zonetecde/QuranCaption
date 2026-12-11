pragma ComponentBehavior: Bound

import QtQuick
import QtQuick.Controls
import QtQuick.Layouts

ColumnLayout {
    id: panel
    required property SubtitleReadingSession reading
    required property var theme
    spacing: 6
    RowLayout {
        Layout.fillWidth: true
        Label {
            Layout.fillWidth: true
            text: qsTrId("editor.reading.playbackSpeed")
            color: panel.theme.text
            font.weight: Font.DemiBold
            wrapMode: Text.Wrap
        }
        Label {
            visible: panel.reading.effectiveRate !== panel.reading.rate
            text: panel.reading.effectiveRate + "×"
            color: panel.theme.accent
            padding: 2
            leftPadding: 8
            rightPadding: 8
            font.pixelSize: panel.theme.sectionSize
            background: Rectangle {
                radius: 4
                color: panel.theme.surface
            }
            font.weight: Font.DemiBold
        }
    }
    Slider {
        id: speed
        objectName: "readingRateSlider"
        readonly property var rates: [0.75, 1, 1.5, 1.75, 2]
        Layout.fillWidth: true
        implicitWidth: 120
        implicitHeight: panel.reading.editor.mobile ? 48 : 36
        padding: 3
        to: rates.length - 1
        value: rates.indexOf(panel.reading.rate)
        stepSize: 1
        snapMode: Slider.SnapAlways
        onMoved: panel.reading.setOption("rate", rates[Math.round(value)])
        Accessible.name: qsTrId("editor.reading.playbackSpeed")
        Accessible.description: panel.reading.effectiveRate + "×"
        ToolTip.visible: (hovered || visualFocus) && !panel.reading.editor.mobile
        ToolTip.text: qsTrId("editor.reading.holdSpeed")
        background: Rectangle {
            radius: 7
            color: panel.theme.bg
            border.width: speed.visualFocus ? 2 : 1
            border.color: speed.visualFocus ? panel.theme.accent : panel.theme.line
        }
        handle: Rectangle {
            x: speed.leftPadding + speed.visualPosition * (speed.availableWidth - width)
            y: speed.topPadding
            width: speed.availableWidth / speed.rates.length
            height: speed.availableHeight
            radius: 4
            color: panel.theme.accent
        }
        Row {
            x: speed.leftPadding
            y: speed.topPadding
            height: speed.availableHeight
            z: 2
            layoutDirection: speed.mirrored ? Qt.RightToLeft : Qt.LeftToRight
            Repeater {
                model: speed.rates
                Label {
                    required property int index
                    required property real modelData
                    width: speed.handle.width
                    height: speed.availableHeight
                    text: modelData + (speed.width >= 180 ? "×" : "")
                    horizontalAlignment: Text.AlignHCenter
                    verticalAlignment: Text.AlignVCenter
                    font.pixelSize: speed.width < 160 ? 11 : 12
                    font.weight: index === speed.value ? Font.Bold : Font.Medium
                    color: index === speed.value ? panel.theme.accentText : panel.theme.secondaryText
                    Accessible.ignored: true
                }
            }
        }
    }
}
