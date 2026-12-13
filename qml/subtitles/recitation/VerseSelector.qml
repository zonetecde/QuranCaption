pragma ComponentBehavior: Bound

import QtQuick
import "../../components"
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
    property bool inlineControls: false

    readonly property bool inputActive: chapterPicker.searching || chapterPicker.activeFocus || versePicker.activeFocus

    signal verseRequested(int chapter, int number)
    signal focusRequested()

    Layout.fillWidth: true
    Layout.maximumWidth: selector.phoneCaptions ? Infinity : 430
    Layout.alignment: Qt.AlignLeft
    columns: selector.phoneCaptions || (!selector.inlineControls && selector.width < 330) ? 2 : 4

    Label {
        visible: !selector.phoneCaptions
        text: qsTrId("editor.subtitle.surah")
        color: selector.theme.secondaryText
        font.pixelSize: 14
        font.weight: Font.Medium
    }

    SurahPicker {
        id: chapterPicker
        theme: selector.theme
        chapters: selector.chapters
        surah: selector.surah
        Layout.fillWidth: true
        Layout.minimumWidth: 0
        Layout.preferredWidth: 200
        implicitHeight: selector.phoneCaptions ? 48 : 40
        onChosen: chapter => {
            if (selector.surah !== chapter)
                selector.verseRequested(chapter, 1)
            selector.focusRequested()
        }
    }

    Label {
        visible: !selector.phoneCaptions
        text: qsTrId("editor.subtitle.ayah")
        color: selector.theme.secondaryText
        font.pixelSize: 14
        font.weight: Font.Medium
    }

    AppSpinBox {
        theme: selector.theme
        id: versePicker
        objectName: "quranAyah"
        Layout.preferredWidth: selector.phoneCaptions ? 124 : 120
        Layout.minimumWidth: selector.inlineControls ? Layout.preferredWidth : 0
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
