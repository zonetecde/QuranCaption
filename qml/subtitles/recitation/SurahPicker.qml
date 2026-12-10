pragma ComponentBehavior: Bound

import QtQuick
import QtQuick.Controls
import "../../components"

Button {
    id: picker
    objectName: "quranSurah"
    required property var theme
    required property var chapters
    required property int surah
    readonly property alias searching: popup.visible
    readonly property var selected: chapters.find(chapter => chapter.id === surah)
    readonly property string query: normalize(search.text)
    readonly property var matches: query ? chapters.filter(chapter => normalize(label(chapter)).includes(query)) : chapters
    signal chosen(int chapter)

    /** @param {Object} chapter Catalogue entry. @returns {string} Numbered chapter name. */
    function label(chapter) { return chapter.id + ". " + chapter.name }
    /** @param {string} value Name or query. @returns {string} Text with V3 search separators removed. */
    function normalize(value) { return value.toLowerCase().replace(/[\s'.’-]/g, "") }
    /** @param {number} index Position in the filtered list. */
    function choose(index) {
        const chapter = matches[index]
        if (chapter) {
            popup.close()
            chosen(chapter.id)
        }
    }

    text: selected ? label(selected) : qsTrId("editor.subtitle.searchSurah")
    Accessible.role: Accessible.ComboBox
    Accessible.name: qsTrId("editor.subtitle.surah") + " " + text
    leftPadding: 10
    contentItem: Label {
        text: picker.text
        verticalAlignment: Text.AlignVCenter
        elide: Text.ElideRight
        color: picker.theme.text
    }
    background: Rectangle {
        color: picker.hovered ? picker.theme.elevated : picker.theme.panel
        border.color: picker.visualFocus ? picker.theme.accent : picker.theme.line
        radius: 5
    }
    onClicked: popup.open()
    Keys.onDownPressed: popup.open()

    Popup {
        id: popup
        width: picker.width
        height: search.height + Math.min(Math.max(1, results.count) * 40, 240,
            Math.max(40, picker.Window.height - picker.mapToItem(null, 0, picker.height).y - bottomMargin))
        padding: 0
        margins: 4
        focus: true
        onAboutToShow: {
            search.clear()
            results.currentIndex = results.count ? 0 : -1
            results.positionViewAtBeginning()
        }
        onOpened: search.forceActiveFocus()
        background: Rectangle {
            radius: 5
            color: picker.theme.panel
            border.color: picker.theme.line
        }
        contentItem: Item {
            TextField {
                id: search
                objectName: "surahSearch"
                width: parent.width
                height: picker.height
                leftPadding: picker.leftPadding
                placeholderText: qsTrId("editor.subtitle.searchSurah")
                Accessible.name: placeholderText
                background: Rectangle {
                    radius: 5
                    color: picker.theme.panel
                    border.width: 2
                    border.color: picker.theme.accent
                }
                color: picker.theme.text
                placeholderTextColor: picker.theme.muted
                Keys.onDownPressed: results.currentIndex = Math.min(results.count - 1, results.currentIndex + 1)
                Keys.onUpPressed: results.currentIndex = Math.max(results.count ? 0 : -1, results.currentIndex - 1)
                onAccepted: picker.choose(results.currentIndex)
            }
            ListView {
                id: results
                objectName: "surahResults"
                anchors { top: search.bottom; left: parent.left; right: parent.right; bottom: parent.bottom; margins: 1 }
                clip: true
                model: picker.matches
                onModelChanged: currentIndex = count ? 0 : -1
                highlightMoveDuration: 0
                ScrollBar.vertical: ScrollBar { policy: size < 1 ? ScrollBar.AlwaysOn : ScrollBar.AlwaysOff }
                delegate: AppItemDelegate {
                    theme: picker.theme
                    required property int index
                    required property var modelData
                    width: results.width
                    height: 40
                    leftPadding: picker.leftPadding
                    text: picker.label(modelData)
                    highlighted: hovered || ListView.isCurrentItem
                    palette.text: picker.theme.text
                    onClicked: picker.choose(index)
                }
                Label {
                    anchors.centerIn: parent
                    visible: results.count === 0
                    text: qsTrId("editor.subtitle.noMatchingSurah")
                    color: picker.theme.muted
                }
            }
        }
    }
}
