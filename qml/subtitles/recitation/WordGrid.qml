pragma ComponentBehavior: Bound

import QtQuick
import "../../components"
import QtQuick.Controls
import QtQuick.Layouts

Flickable {
    id: wordsView

    required property var theme
    required property var words
    property var annotations: []
    property bool showTranslation: true
    property bool showTransliteration: false
    required property string quranFont
    required property int firstWord
    required property int lastWord
    property bool phoneCaptions: false
    property bool editing: false

    signal wordSelected(int index)
    signal rangeSelected(int anchor, int end)

    /** Scrolls the logical end of the range into view after the word layout updates. */
    function ensureSelectionVisible() {
        wordFlow.forceLayout()
        const word = wordRepeater.itemAt(lastWord)
        if (!word)
            return
        const top = wordFlow.y + word.y
        if (top < wordsView.contentY)
            wordsView.contentY = top
        else if (top + word.height > wordsView.contentY + wordsView.height)
            wordsView.contentY = Math.min(top, top + word.height - wordsView.height)
    }

    Layout.fillWidth: true
    Layout.fillHeight: true
    Layout.minimumHeight: 52
    clip: true
    boundsBehavior: Flickable.StopAtBounds
    flickableDirection: Flickable.VerticalFlick
    interactive: contentHeight > height
    contentWidth: width
    contentHeight: wordFlow.height

    ScrollBar.vertical: AppScrollBar {}

    Rectangle {
        parent: wordsView
        anchors.fill: parent
        z: -1
        radius: 8
        color: wordsView.theme.panel
        border.color: wordsView.editing ? wordsView.theme.subtitleStart : wordsView.theme.line
    }

    Flow {
        id: wordFlow
        width: Math.max(0, wordsView.width - 12)
        x: (wordsView.width - childrenRect.width) / 2 - childrenRect.x
        y: Math.max(0, (wordsView.height - height) / 2)
        height: implicitHeight
        spacing: 0
        layoutDirection: Qt.RightToLeft

        Repeater {
            id: wordRepeater
            model: wordsView.words

            delegate: WordTile {
                id: word
                required property int index
                required property string modelData
                readonly property var annotation: wordsView.annotations[index]
                selected: index >= wordsView.firstWord && index <= wordsView.lastWord
                selectionSize: {
                    const tiles = wordFlow.children
                    if (!selected || (index > wordsView.firstWord && tiles[index - 1]?.y === y))
                        return Qt.size(0, 0)
                    // The rightmost selected word paints one outline for the whole RTL row.
                    let left = x
                    let tallest = height
                    for (let i = index + 1; i <= wordsView.lastWord && tiles[i]?.y === y; ++i) {
                        left = tiles[i].x
                        tallest = Math.max(tallest, tiles[i].height)
                    }
                    return Qt.size(x + width - left, tallest)
                }
                theme: wordsView.theme
                quranFont: wordsView.quranFont
                translation: wordsView.showTranslation ? annotation?.translation ?? "" : ""
                transliteration: wordsView.showTransliteration ? annotation?.transliteration ?? "" : ""
                compact: wordsView.phoneCaptions

                objectName: "quranWord" + index
                width: Math.min(implicitWidth, wordFlow.width)
                text: modelData
                height: wordsView.phoneCaptions ? Math.max(48, implicitHeight) : implicitHeight
                Accessible.onPressAction: wordsView.wordSelected(index)
            }
        }
    }
    Item {
        anchors.fill: wordFlow
        z: 1
        TapHandler {
            onTapped: point => {
                const word = wordFlow.childAt(point.position.x, point.position.y)
                if (word?.index !== undefined)
                    wordsView.wordSelected(word.index)
            }
        }
        component RangeDrag: DragHandler {
            target: null
            readonly property int anchorIndex: wordFlow.childAt(centroid.pressPosition.x, centroid.pressPosition.y)?.index ?? -1

            /** Extends the range only while the pointer is over a word. */
            function updateRange() {
                if (!active || anchorIndex < 0)
                    return
                const index = wordFlow.childAt(centroid.position.x, centroid.position.y)?.index
                if (index !== undefined)
                    wordsView.rangeSelected(anchorIndex, index)
            }
            onActiveChanged: updateRange()
            onCentroidChanged: updateRange()
        }

        RangeDrag { acceptedDevices: PointerDevice.Mouse | PointerDevice.Stylus | PointerDevice.TouchPad }
        RangeDrag {
            acceptedDevices: PointerDevice.TouchScreen
            yAxis.enabled: false
        }
    }
}
