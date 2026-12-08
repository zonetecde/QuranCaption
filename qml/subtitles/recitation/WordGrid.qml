pragma ComponentBehavior: Bound

import QtQuick
import QtQuick.Controls
import QtQuick.Layouts

Flickable {
    id: wordsView

    required property var theme
    required property var words
    required property string quranFont
    required property int firstWord
    required property int lastWord
    property bool phoneCaptions: false

    signal wordSelected(int index)

    /** Scrolls the logical end of the range into view after the word layout updates. */
    function ensureSelectionVisible() {
        wordFlow.forceLayout()
        const word = wordRepeater.itemAt(lastWord)
        if (!word)
            return
        if (word.y < wordsView.contentY)
            wordsView.contentY = word.y
        else if (word.y + word.height > wordsView.contentY + wordsView.height)
            wordsView.contentY = Math.min(word.y, word.y + word.height - wordsView.height)
    }


    Layout.fillWidth: true
    Layout.fillHeight: true
    Layout.minimumHeight: 52
    clip: true
    boundsBehavior: Flickable.StopAtBounds
    flickableDirection: Flickable.VerticalFlick
    contentWidth: width
    contentHeight: wordFlow.height

    ScrollBar.vertical: ScrollBar {}

    Flow {
        id: wordFlow
        width: Math.max(0, wordsView.width - 12)
        y: wordsView.phoneCaptions ? Math.max(0, (wordsView.height - height) / 2) : 0
        height: implicitHeight
        spacing: 4
        layoutDirection: Qt.RightToLeft

        Repeater {
            id: wordRepeater
            model: wordsView.words

            delegate: Button {
                id: word
                required property int index
                required property string modelData
                readonly property bool selected: index >= wordsView.firstWord && index <= wordsView.lastWord

                objectName: "quranWord" + index
                width: Math.min(implicitWidth, wordFlow.width)
                text: modelData
                padding: 8
                height: wordsView.phoneCaptions ? Math.max(48, implicitHeight) : implicitHeight
                focusPolicy: Qt.NoFocus
                onClicked: wordsView.wordSelected(index)

                contentItem: Label {
                    text: word.text
                    textFormat: Text.PlainText
                    horizontalAlignment: Text.AlignHCenter
                    verticalAlignment: Text.AlignVCenter
                    wrapMode: Text.Wrap
                    font.family: wordsView.quranFont
                    font.pixelSize: 26
                    color: word.selected ? wordsView.theme.accentText : wordsView.theme.text
                }

                background: Rectangle {
                    radius: 5
                    color: word.selected ? wordsView.theme.accent : word.hovered ? wordsView.theme.elevated : "transparent"
                    border.color: word.selected ? wordsView.theme.accent
                        : wordsView.phoneCaptions ? "transparent" : wordsView.theme.line
                }
            }
        }
    }
}
