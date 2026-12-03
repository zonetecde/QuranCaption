pragma ComponentBehavior: Bound

import QtQuick
import QtQuick.Controls
import QtQuick.Layouts
import "../components"

EditorPanel {
    id: workspace
    objectName: "subtitlesWorkspace"

    required property var store
    required property var project
    required property real positionUs
    required property var subtitle
    required property bool selectionEditable
    required property bool shortcutsEnabled
    required property bool importAvailable
    property string quranFont
    property var editing: null
    property var editingFormula: null
    property real markedStartUs: -1
    property string lastPlacedCueId

    readonly property string projectId: project.id || ""
    readonly property bool recitation: project.initialWorkflow === "recitation"
    readonly property var draft: recitation ? editingFormula || words.content : transcript.content
    readonly property bool inputActive: visible && (words.inputActive || transcript.inputActive || presets.visible)
    readonly property bool keyboardActive: visible && shortcutsEnabled && !inputActive
    readonly property bool canSave: Boolean(draft && store?.appendSubtitleContent)
    readonly property real nextStartUs: {
        if (markedStartUs >= 0)
            return markedStartUs
        const clips = project.clips
        const tracks = project.tracks
        const lastPlaced = lastPlacedCueId && Array.from(clips || []).find(clip => clip.id === lastPlacedCueId)
        return lastPlaced ? lastPlaced.outUs : clips && tracks ? store.subtitleAppendStart?.() ?? 0 : 0
    }

    signal saved(string clipId)
    signal importRequested()
    signal placementRejected(string message)

    onProjectIdChanged: Qt.callLater(resetDraft)

    /** Clears any cue draft and returns to the first word for a new project. */
    function resetDraft() {
        markedStartUs = -1
        lastPlacedCueId = ""
        editing = null
        editingFormula = null
        words.corpusVersion = ""
        words.setVerse(1, 1, false)
        transcript.clear()
    }

    /**
     * Opens a selected cue without changing the new-cue workflow on timeline selection.
     * @param {Object} clip The selected timeline cue.
     */
    function editCue(clip) {
        if (recitation && clip.content.kind === "quranFragment" && !words.load(clip.content))
            return
        editing = clip
        editingFormula = recitation && clip.content.kind === "presetFormula" ? clip.content : null
        if (!recitation)
            transcript.load(clip.content)
    }

    /** Finishes editing and clears the text draft in a caption project. */
    function cancelEdit() {
        if (editing && !recitation)
            transcript.clear()
        if (editing && recitation && words.corpusVersion)
            words.corpusVersion = ""
        editing = null
        editingFormula = null
    }

    /**
     * Saves one subtitle, ending at the playhead for a new cue.
     * @param {Object} content The saved Quran range, preset, or transcript.
     */
    function submit(content) {
        if (!content || !store?.appendSubtitleContent)
            return
        const edited = editing
        const current = edited && Array.from(project.clips || []).find(clip => clip.id === edited.id)
        if (edited && !current) {
            cancelEdit()
            return
        }
        const clipId = current ? store.saveSubtitleContent(current.id, content, current.inUs, current.outUs)
            : store.appendSubtitleContent(content, Math.round(positionUs), nextStartUs)
        if (!clipId) {
            const message = store.errorMessage
            if (message === qsTrId("editor.subtitle.playheadAfterStart")
                    || message === qsTrId("editor.subtitle.overlap")
                    || message === qsTrId("editor.timeline.trackLocked"))
                placementRejected(message)
            return
        }

        if (!edited) {
            lastPlacedCueId = clipId
            markedStartUs = -1
        }
        cancelEdit()
        if (recitation && content.kind === "quranFragment")
            words.advanceAfterSave()
        else if (!recitation)
            transcript.clear()
        saved(clipId)
    }

    /**
     * Inserts a recitation formula through the same timing and history command as a verse.
     * @param {string} id The formula's stable identifier.
     */
    function submitPreset(id) {
        submit({kind: "presetFormula", formulaId: id, formulaVersion: 1})
    }

    Shortcut {
        sequence: "Up"
        enabled: workspace.keyboardActive && workspace.recitation
        onActivated: words.selectNextWord()
    }

    Shortcut {
        sequence: "Down"
        enabled: workspace.keyboardActive && workspace.recitation
        onActivated: words.selectPreviousWord()
    }

    Shortcut {
        sequences: ["Return", "Enter"]
        enabled: workspace.keyboardActive && workspace.canSave
        autoRepeat: false
        onActivated: workspace.submit(workspace.draft)
    }

    Shortcut {
        id: markStartShortcut
        sequence: "Shift+I"
        enabled: workspace.keyboardActive && !workspace.editing
        autoRepeat: false
        onActivated: markStart.clicked()
    }

    Shortcut {
        id: silence
        sequence: "S"
        enabled: workspace.keyboardActive && workspace.recitation
        autoRepeat: false
        onActivated: workspace.submitPreset("silence")
    }

    Shortcut {
        id: basmala
        sequence: "B"
        enabled: workspace.keyboardActive && workspace.recitation
        autoRepeat: false
        onActivated: workspace.submitPreset("basmala")
    }

    Shortcut {
        id: istiadha
        sequence: "A"
        enabled: workspace.keyboardActive && workspace.recitation
        autoRepeat: false
        onActivated: workspace.submitPreset("istiadha")
    }

    ColumnLayout {
        anchors.fill: parent
        anchors.margins: 8
        spacing: 6

        ScrollView {
            id: contentScroll
            Layout.fillWidth: true
            Layout.fillHeight: true
            contentWidth: availableWidth
            clip: true

            ColumnLayout {
                width: contentScroll.availableWidth
                height: Math.max(implicitHeight, contentScroll.availableHeight)
                spacing: 6

                Flow {
                    Layout.fillWidth: true
                    spacing: 6

                    Button {
                        id: presetButton
                        objectName: "subtitlePresetButton"
                        visible: workspace.recitation
                        text: qsTrId("editor.subtitle.presets")
                        onClicked: presets.open()

                        EditorMenu {
                            id: presets
                            y: presetButton.height
                            theme: workspace.theme

                            Instantiator {
                                model: workspace.recitation ? workspace.store.subtitleFormulas?.() || [] : []
                                delegate: EditorMenu.Command {
                                    required property var modelData
                                    text: modelData.name
                                    shortcutText: modelData.id === "silence" ? silence.nativeText
                                        : modelData.id === "basmala" ? basmala.nativeText
                                            : modelData.id === "istiadha" ? istiadha.nativeText : ""
                                    onTriggered: workspace.submitPreset(modelData.id)
                                }
                                onObjectAdded: (index, item) => presets.insertItem(index, item)
                                onObjectRemoved: (index, item) => presets.removeItem(item)
                            }
                        }
                    }

                    Button {
                        id: markStart
                        objectName: "markSubtitleStartButton"
                        enabled: !workspace.editing
                        text: qsTrId("editor.subtitle.markNextStart")
                        ToolTip.visible: hovered
                        ToolTip.text: markStartShortcut.nativeText
                        onClicked: workspace.markedStartUs = Math.max(0, Math.round(workspace.positionUs))
                    }

                    Button {
                        objectName: "editSelectedSubtitleButton"
                        visible: workspace.selectionEditable && Boolean(workspace.subtitle)
                            && (workspace.recitation
                                ? ["quranFragment", "presetFormula"].includes(workspace.subtitle?.content?.kind)
                                : ["freeText", "quranFragment", "structuredTranscript"].includes(workspace.subtitle?.content?.kind))
                        enabled: !workspace.editing
                        text: qsTrId("editor.subtitle.editSelected")
                        onClicked: workspace.editCue(workspace.subtitle)
                    }

                    Button {
                        objectName: "importSrtButton"
                        visible: !workspace.recitation && workspace.importAvailable
                        text: qsTrId("editor.subtitle.importSrt")
                        onClicked: workspace.importRequested()
                    }
                }

                QuranWordPicker {
                    id: words
                    objectName: "recitationWordPicker"
                    Layout.fillWidth: true
                    Layout.fillHeight: true
                    Layout.preferredHeight: 150
                    visible: workspace.recitation
                    store: workspace.store
                    theme: workspace.theme
                    quranFont: workspace.quranFont
                    onContentChanged: workspace.editingFormula = null
                }

                TranscriptComposer {
                    id: transcript
                    Layout.fillWidth: true
                    Layout.fillHeight: true
                    Layout.minimumHeight: 140
                    visible: !workspace.recitation
                    store: workspace.store
                    theme: workspace.theme
                    quranFont: workspace.quranFont
                    onSubmitRequested: workspace.submit(content)
                }

                Label {
                    Layout.fillWidth: true
                    text: workspace.editingFormula
                        ? workspace.store.subtitleText(workspace.editingFormula)
                        : workspace.editing ? qsTrId("editor.subtitle.editingSelection")
                            : qsTrId("editor.subtitle.cueAtPlayhead").arg(workspace.nextStartUs / 1000000)
                    color: workspace.theme.muted
                    wrapMode: Text.Wrap
                }
            }
        }

        RowLayout {
            Button {
                objectName: "saveSubtitleButton"
                text: workspace.editing ? qsTrId("editor.subtitle.save") : qsTrId("editor.subtitle.place")
                enabled: workspace.canSave
                onClicked: workspace.submit(workspace.draft)
            }

            Button {
                visible: Boolean(workspace.editing) || workspace.markedStartUs >= 0
                text: qsTrId("common.cancel")
                onClicked: {
                    if (workspace.editing)
                        workspace.cancelEdit()
                    else
                        workspace.markedStartUs = -1
                }
            }
        }
    }
}
