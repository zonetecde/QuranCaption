pragma ComponentBehavior: Bound

import QtQuick
import QtQuick.Controls

Button {
    id: tile
    required property var theme
    required property string quranFont
    required property string translation
    required property string transliteration
    required property bool selected
    required property size selectionSize
    required property bool compact
    focusPolicy: Qt.NoFocus
    padding: compact ? 6 : 9
    Accessible.name: [text, translation, transliteration].filter(Boolean).join(" ")
    contentItem: Column {
        spacing: 2
        Label {
            id: arabic
            width: parent.width
            text: tile.text
            font.family: tile.quranFont
            font.pixelSize: tile.compact ? 27 : 36
            color: tile.theme.text
            textFormat: Text.PlainText
            horizontalAlignment: Text.AlignHCenter
        }
        component Annotation: Label {
            width: parent.width
            visible: text.length > 0
            textFormat: Text.PlainText
            font.pixelSize: tile.compact ? 11 : 13
            color: tile.theme.secondaryText
            horizontalAlignment: Text.AlignHCenter
            wrapMode: Text.Wrap
        }
        Annotation { id: gloss; text: tile.translation }
        Annotation { id: phonetics; text: tile.transliteration; font.italic: true }
    }
    // Measure the labels independently of the width that the wrapping flow allocates.
    implicitWidth: Math.max(arabic.implicitWidth, gloss.implicitWidth, phonetics.implicitWidth) + leftPadding + rightPadding
    background: Rectangle {
        radius: 9
        color: !tile.selected && tile.hovered ? tile.theme.elevated : "transparent"
        Rectangle {
            anchors.right: parent.right
            width: tile.selectionSize.width
            height: tile.selectionSize.height
            visible: width > 0
            radius: parent.radius
            color: tile.theme.surface
            border.color: tile.theme.accent
            border.width: 2
        }
    }
}
