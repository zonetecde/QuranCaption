pragma ComponentBehavior: Bound

import QtQuick
import QtQuick.Controls
import QtQuick.Layouts

GridLayout {
    id: selector

    required property var theme
    required property var chapters
    required property int surah
    required property int ayah
    required property int ayahCount
    property bool phoneCaptions: false

    readonly property bool inputActive: chapterPicker.popup.visible || chapterPicker.activeFocus || versePicker.activeFocus
    readonly property int windowHeight: Window.height

    signal verseRequested(int chapter, int number)
    signal focusRequested()

    Layout.fillWidth: true
    columns: selector.phoneCaptions || selector.width < 330 ? 2 : 4

    Label {
        visible: !selector.phoneCaptions
        text: qsTrId("editor.subtitle.surah")
        color: selector.theme.muted
    }

    ComboBox {
        id: chapterPicker
        objectName: "quranSurah"
        Layout.fillWidth: true
        Layout.minimumWidth: 0
        implicitHeight: selector.phoneCaptions ? 48 : Math.max(implicitBackgroundHeight + topInset + bottomInset,
            implicitContentHeight + topPadding + bottomPadding)
        topInset: selector.phoneCaptions ? 7 : 0
        bottomInset: topInset
        Accessible.name: qsTrId("editor.subtitle.surah")
        model: selector.chapters
        textRole: "name"
        valueRole: "id"
        currentIndex: selector.surah - 1

        popup: Popup {
            y: chapterPicker.height
            width: chapterPicker.width
            height: visible ? Math.min(contentItem.implicitHeight, 240,
                Math.max(chapterPicker.height,
                    selector.windowHeight - chapterPicker.mapToItem(null, 0, y).y - bottomMargin)) : 0
            margins: 6
            padding: 0

            contentItem: ListView {
                clip: true
                implicitHeight: contentHeight
                model: chapterPicker.delegateModel
                currentIndex: chapterPicker.highlightedIndex
                highlightMoveDuration: 0

                ScrollBar.vertical: ScrollBar {
                    policy: size < 1 ? ScrollBar.AlwaysOn : ScrollBar.AlwaysOff
                }
            }

            background: Rectangle {
                color: chapterPicker.palette.window
                border.color: chapterPicker.palette.mid
            }
        }

        onActivated: {
            if (selector.surah !== currentValue)
                selector.verseRequested(currentValue, 1)
            selector.focusRequested()
        }
    }

    Label {
        visible: !selector.phoneCaptions
        text: qsTrId("editor.subtitle.ayah")
        color: selector.theme.muted
    }

    SpinBox {
        id: versePicker
        objectName: "quranAyah"
        Layout.preferredWidth: selector.phoneCaptions ? 124 : 108
        implicitHeight: selector.phoneCaptions ? 48 : Math.max(implicitBackgroundHeight + topInset + bottomInset,
            implicitContentHeight + topPadding + bottomPadding)
        topInset: selector.phoneCaptions ? 7 : 0
        bottomInset: topInset
        Accessible.name: qsTrId("editor.subtitle.ayah")
        editable: true
        from: 1
        to: selector.ayahCount
        value: selector.ayah
        onValueModified: {
            selector.verseRequested(selector.surah, value)
            selector.focusRequested()
        }
    }
}
