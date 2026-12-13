pragma ComponentBehavior: Bound
import QtQuick
import QtQuick.Controls
import QtQuick.Layouts
import "../components"
import "../subtitles/recitation"

ColumnLayout {
    id: pickers
    required property var theme
    required property var reciters
    required property var reciter
    required property var chapters
    required property int chapter
    required property bool verified
    required property bool timed
    signal reciterChosen(string slug)
    signal chapterChosen(int number)
    spacing: 8

    /** @param {boolean} available Whether timings exist. @param {string} caption Positive label. @returns {Object} Picker hint. */
    function timingHint(available, caption) {
        return {hint: available ? caption : qsTrId("recitations.audioOnly"), accentHint: Boolean(available)}
    }

    Label { text: qsTrId("recitations.recording"); color: pickers.theme.secondaryText; font.weight: Font.Medium }
    SearchPicker {
        objectName: "recitationRecording"
        Layout.fillWidth: true
        Layout.preferredWidth: 1
        implicitHeight: 48
        theme: pickers.theme
        entries: pickers.reciters.map(r => Object.assign({id: r.slug, label: r.label},
            pickers.timingHint(r.timed?.length > 0, qsTrId("recitations.timedChapters"))))
        selectedValue: pickers.reciter?.slug ?? ""
        prompt: qsTrId("recitations.choose")
        searchPrompt: qsTrId("recitations.search")
        emptyText: qsTrId("recitations.noMatches")
        showHints: true
        onPicked: value => pickers.reciterChosen(value)
    }
    Label { Layout.topMargin: 4; text: qsTrId("editor.subtitle.surah"); color: pickers.theme.secondaryText; font.weight: Font.Medium }
    SurahPicker {
        Layout.fillWidth: true
        Layout.preferredWidth: 1
        implicitHeight: 48
        theme: pickers.theme
        enabled: !!pickers.reciter
        chapters: pickers.chapters
        surah: pickers.chapter
        chapterHints: number => pickers.timingHint(number === pickers.chapter && pickers.verified
            ? pickers.timed : pickers.reciter?.timed?.includes(number), qsTrId("recitations.timedAvailable"))
        onChosen: number => pickers.chapterChosen(number)
    }
}
