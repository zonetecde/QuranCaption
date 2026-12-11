pragma ComponentBehavior: Bound
import QtQuick
import "../../components"

SearchPicker {
    id: picker
    objectName: "quranSurah"
    required property var chapters
    required property int surah
    property var chapterHints: null
    signal chosen(int chapter)
    selectedValue: surah
    entries: chapters.map(chapter => Object.assign({id: chapter.id, label: chapter.id + ". " + chapter.name},
        chapterHints ? chapterHints(chapter.id) : {}))
    showHints: chapterHints !== null
    prompt: qsTrId("editor.subtitle.searchSurah")
    fieldName: qsTrId("editor.subtitle.surah")
    emptyText: qsTrId("editor.subtitle.noMatchingSurah")
    onPicked: value => chosen(value)
}
