pragma ComponentBehavior: Bound

import QtQuick
import QtQuick.Controls
import QtQuick.Layouts

ColumnLayout {
    id: panel
    required property SubtitleReadingSession reading
    required property var theme
    required property bool recitation
    spacing: 4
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
            text: panel.reading.effectiveRate + "×"
            color: panel.theme.accent
            font.pixelSize: 20
            font.weight: Font.DemiBold
        }
    }
    Slider {
        id: speed
        objectName: "readingRateSlider"
        readonly property var rates: [0.75, 1, 1.5, 1.75, 2]
        Layout.fillWidth: true
        implicitWidth: 140
        implicitHeight: 44
        horizontalPadding: 8
        to: rates.length - 1
        value: rates.indexOf(panel.reading.rate)
        stepSize: 1
        snapMode: Slider.SnapAlways
        Accessible.name: qsTrId("editor.reading.playbackSpeed")
        Accessible.description: panel.reading.rate + "×"
        onMoved: panel.reading.setOption("rate", rates[Math.round(value)])
        background: Rectangle {
            id: rail
            x: speed.leftPadding + speed.handle.width / 2
            y: 13
            width: speed.availableWidth - speed.handle.width
            height: 3
            radius: 2
            color: panel.theme.line
            Rectangle {
                height: parent.height
                width: parent.width * speed.position
                x: speed.mirrored ? parent.width - width : 0
                radius: parent.radius
                color: panel.theme.accent
            }
            Repeater {
                model: speed.rates
                Item {
                    id: tick
                    required property int index
                    required property real modelData
                    x: (speed.mirrored ? speed.to - index : index) * rail.width / speed.to
                    Rectangle {
                        x: -width / 2; y: (rail.height - height) / 2
                        width: 5; height: 5; radius: 3
                        color: tick.index <= speed.value ? panel.theme.accent : panel.theme.muted
                    }
                    Label {
                        anchors.horizontalCenter: parent.horizontalCenter
                        y: 10
                        visible: speed.width >= 185 || tick.index === 0 || tick.index === speed.to
                        text: tick.modelData + "×"
                        font.pixelSize: 11
                        color: tick.index === speed.value ? panel.theme.text : panel.theme.secondaryText
                    }
                }
            }
        }
        handle: Rectangle {
            x: speed.leftPadding + speed.visualPosition * (speed.availableWidth - width)
            y: rail.y + (rail.height - height) / 2
            width: 16; height: 16; radius: 8
            color: speed.pressed || speed.visualFocus ? panel.theme.accent : panel.theme.text
            border.width: 2
            border.color: panel.theme.accent
        }
    }
    Label {
        Layout.fillWidth: true
        visible: !panel.reading.editor.mobile
        text: qsTrId("editor.reading.holdSpeed")
        color: panel.theme.muted
        font.pixelSize: 12
        wrapMode: Text.Wrap
    }
    Rectangle {
        Layout.fillWidth: true
        Layout.topMargin: 9; Layout.bottomMargin: 8
        visible: panel.recitation
        implicitHeight: 1
        color: panel.theme.line
    }
    Label {
        visible: panel.recitation
        text: qsTrId("editor.reading.displayOptions")
        color: panel.theme.text
        font.weight: Font.DemiBold
    }
    component OptionSwitch: Switch {
        id: option
        visible: panel.recitation
        Layout.fillWidth: true
        implicitHeight: Math.max(panel.reading.editor.mobile ? 44 : 34, implicitContentHeight + 8)
        padding: 2
        rightPadding: indicator.width + 10
        contentItem: Label {
            text: option.text
            verticalAlignment: Text.AlignVCenter
            wrapMode: Text.Wrap
            color: option.hovered || option.visualFocus ? panel.theme.text : panel.theme.secondaryText
        }
        indicator: Rectangle {
            x: option.width - width - 2
            anchors.verticalCenter: parent.verticalCenter
            implicitWidth: 32; implicitHeight: 18; radius: 9
            color: option.checked ? panel.theme.accent : panel.theme.surface
            border.color: option.visualFocus ? panel.theme.text : option.checked ? panel.theme.accent : panel.theme.muted
            Rectangle {
                x: 3 + option.visualPosition * (parent.width - width - 6)
                y: 3; width: 12; height: 12; radius: 6
                color: option.checked ? panel.theme.bg : panel.theme.secondaryText
            }
        }
    }
    OptionSwitch {
        objectName: "showWordTranslation"
        text: qsTrId("editor.reading.wordTranslation")
        checked: panel.reading.showTranslation
        onToggled: panel.reading.setOption("translation", checked)
    }
    OptionSwitch {
        objectName: "showWordTransliteration"
        text: qsTrId("editor.reading.wordTransliteration")
        checked: panel.reading.showTransliteration
        onToggled: panel.reading.setOption("transliteration", checked)
    }
}
