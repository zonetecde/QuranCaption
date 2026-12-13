pragma ComponentBehavior: Bound
import QtQuick
import QtQuick.Controls
import QtQuick.Layouts
import "../components"
ColumnLayout {
    id: panel
    required property var theme
    required property var library
    property var project
    property double positionUs: 0
    signal importRequested(var source)
    readonly property string projectId: project?.id ?? ""
    property string provider: "QUA"
    property string slug: ""
    readonly property var reciter: library?.reciters.find(r => r.slug === slug)
    readonly property var chapters: (library?.chapters ?? []).filter(c => reciter?.chapters.includes(c.id))
    property int chapter: 0
    readonly property int verseCount: chapters.find(c => c.id === chapter)?.ayahCount ?? 1
    readonly property var recording: library?.recording ?? ({})
    readonly property bool requestTiming: Boolean(project?.quranTrackId)
    readonly property bool withTiming: options.withTiming
    property bool initialized: false
    property var pending: null
    spacing: 6
    /** Refreshes the active source catalog. @returns {void} */
    function loadCatalog() {
        pending = null
        if (initialized && visible && library) library.load(provider)
    }
    /** Selects a recording and resets its verse range. @param {number} number Surah number. @returns {void} */
    function selectChapter(number) {
        pending = null
        chapter = number
        options.first = 1
        options.last = verseCount
        if (library && reciter) library.select(reciter, number, requestTiming)
    }
    /** Captures the destination before metadata resolution starts. @param {number} atUs Timeline position. @returns {void} */
    function requestImport(atUs) {
        pending = {projectId: projectId, anchorUs: atUs}
        library.prepare(options.first, options.last, options.timing)
    }
    Component.onCompleted: { initialized = true; loadCatalog() }
    onVisibleChanged: {
        if (visible) loadCatalog()
        else if (initialized && library) { pending = null; library.cancel() }
    }
    onProjectIdChanged: loadCatalog()
    onProviderChanged: { slug = ""; chapter = 0; loadCatalog() }
    Connections {
        target: panel.library
        /** Restores the selection only if the new catalog contains that recording. */
        function onCatalogChanged() {
            if (panel.visible && panel.reciter)
                panel.selectChapter(panel.reciter.chapters.includes(panel.chapter) ? panel.chapter : panel.reciter.chapters[0])
        }
        /** Forwards acquisition only to the project that requested it. @param {Object} source Provider result. */
        function onReady(source) {
            if (!panel.pending || !panel.visible || panel.pending.projectId !== panel.projectId) return
            const placed = Object.assign({}, source, {anchorUs: panel.pending.anchorUs})
            panel.pending = null
            panel.importRequested(placed)
        }
    }
    SourcePanelHeader {
        objectName: "recitationProviderHeader"
        theme: panel.theme
        title: qsTrId("media.source.recitations")
        currentText: panel.provider === "QUA" ? qsTrId("recitations.qua") : qsTrId("recitations.listen")
        options: [{value: "QUA", text: qsTrId("recitations.qua")}, {value: "Listen2Quran", text: qsTrId("recitations.listen")}]
        onChosen: value => panel.provider = value
    }
    ScrollView {
        id: scroller
        Layout.fillWidth: true
        Layout.fillHeight: true
        contentWidth: availableWidth
        clip: true
        ColumnLayout {
            width: scroller.availableWidth
            spacing: 12
            RecitationPickers {
                Layout.fillWidth: true
                theme: panel.theme
                reciters: panel.library?.reciters ?? []
                reciter: panel.reciter
                chapters: panel.chapters
                chapter: panel.chapter
                verified: panel.requestTiming && panel.recording.audio === true && !panel.library.busy
                timed: panel.recording.timed === true
                onReciterChosen: slug => { panel.slug = slug; panel.selectChapter(panel.reciter.chapters[0]) }
                onChapterChosen: number => panel.selectChapter(number)
            }
            RecitationOptions {
                id: options
                Layout.fillWidth: true
                recording: panel.recording
                allowTiming: panel.requestTiming
                theme: panel.theme
                verseCount: panel.verseCount
            }
            AppProgressBar { Layout.fillWidth: true; indeterminate: true; visible: panel.library?.busy ?? false }
            Label {
                Layout.fillWidth: true
                wrapMode: Text.Wrap
                visible: text.length > 0
                text: panel.library?.error || (panel.slug && !panel.reciter && !panel.library?.busy ? qsTrId("recitations.changed") : "")
                color: panel.library?.error ? panel.theme.error : panel.theme.secondaryText
            }
            AppButton {
                visible: !!panel.library?.error
                text: qsTrId("recitations.retry")
                onClicked: if (panel.reciter) panel.selectChapter(panel.chapter); else panel.loadCatalog()
            }
            Rectangle {
                Layout.fillWidth: true
                implicitHeight: 1
                color: panel.theme.line
            }
            GridLayout {
                Layout.fillWidth: true
                columns: width >= startButton.implicitWidth + cursorButton.implicitWidth + columnSpacing ? 2 : 1
                enabled: panel.recording.audio === true && !panel.library.busy
                AppButton {
                    id: startButton
                    objectName: "recitationAtStart"
                    Layout.fillWidth: true
                    text: qsTrId("recitations.atStart")
                    onClicked: panel.requestImport(0)
                }
                AppButton {
                    id: cursorButton
                    objectName: "recitationAtCursor"
                    Layout.fillWidth: true
                    highlighted: true
                    text: qsTrId("recitations.atCursor")
                    onClicked: panel.requestImport(panel.positionUs)
                }
            }
            Label {
                visible: panel.provider === "QUA"
                Layout.fillWidth: true
                wrapMode: Text.Wrap
                padding: 8
                color: panel.theme.secondaryText
                font.pixelSize: 11
                text: qsTrId("recitations.credit")
                background: Rectangle {
                    radius: 8
                    color: Qt.alpha(panel.theme.accent, 0.05)
                    border.color: Qt.alpha(panel.theme.accent, 0.2)
                }
            }
        }
    }
}
