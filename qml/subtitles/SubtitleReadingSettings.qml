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

    SubtitlePlaybackSettings {
        Layout.fillWidth: true
        theme: panel.theme
        reading: panel.reading
    }
    Label {
        Layout.fillWidth: true
        Layout.topMargin: 6
        visible: panel.recitation
        text: qsTrId("editor.reading.displayOptions")
        color: panel.theme.secondaryText
        font.weight: Font.Medium
        font.pixelSize: 14
        wrapMode: Text.Wrap
    }

    component OptionSwitch: Switch {
        id: option
        Layout.fillWidth: true
        implicitHeight: Math.max(panel.reading.editor.mobile ? 48 : 32, implicitContentHeight + 8)
        padding: 4
        leftPadding: 8
        rightPadding: indicator.width + 16
        background: Rectangle {
            radius: 4
            color: option.down || option.hovered ? panel.theme.elevated : "transparent"
            border.width: option.visualFocus ? 2 : 0
            border.color: panel.theme.accent
        }
        contentItem: Label {
            text: option.text
            verticalAlignment: Text.AlignVCenter
            wrapMode: Text.Wrap
            color: panel.theme.text
            font.pixelSize: 14
            font.weight: Font.Medium
        }
        indicator: Rectangle {
            x: option.width - width - 8
            anchors.verticalCenter: parent.verticalCenter
            implicitWidth: 32; implicitHeight: 18; radius: 9
            color: option.checked ? panel.theme.accent : panel.theme.surface
            border.color: option.checked ? panel.theme.accent : panel.theme.muted
            Rectangle {
                x: 3 + option.visualPosition * (parent.width - width - 6)
                y: 3; width: 12; height: 12; radius: 6
                color: option.checked ? panel.theme.bg : panel.theme.secondaryText
            }
        }
    }
    Pane {
        Layout.fillWidth: true
        visible: panel.recitation
        padding: 8
        background: Rectangle { radius: 8; color: panel.theme.surface }
        contentItem: ColumnLayout {
            spacing: 4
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
    }
}
