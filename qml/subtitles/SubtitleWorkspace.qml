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
    property Item footer
    readonly property Item previewSlot: wordPicker.previewSlot
    readonly property real footerHeight: footer ? actions.implicitHeight : 0
    property alias editing: subtitleDraft.editing
    property alias editingFormula: subtitleDraft.editingFormula
    property alias markedStartUs: subtitleDraft.markedStartUs
    property alias lastPlacedCueId: subtitleDraft.lastPlacedCueId

    readonly property alias projectId: subtitleDraft.projectId
    readonly property alias recitation: subtitleDraft.recitation
    readonly property alias draft: subtitleDraft.draft
    readonly property bool inputActive: visible && (wordPicker.inputActive || transcriptComposer.inputActive || actions.menuVisible)
    readonly property bool keyboardActive: visible && shortcutsEnabled && !inputActive
    readonly property alias canSave: subtitleDraft.canSave
    readonly property alias nextStartUs: subtitleDraft.nextStartUs

    signal saved(string clipId)
    signal importRequested()

    /** Clears the cue draft and resets both input workflows. */
    function resetDraft() {
        subtitleDraft.resetDraft()
    }

    /**
     * Opens the selected cue for editing.
     * @param {Object} clip The timeline cue to edit.
     */
    function editCue(clip) {
        subtitleDraft.editCue(clip)
    }

    /** Finishes editing the selected cue. */
    function cancelEdit() {
        subtitleDraft.cancelEdit()
    }

    /**
     * Saves the requested subtitle content.
     * @param {Object} content The Quran range, preset, or transcript.
     */
    function submit(content) {
        subtitleDraft.submit(content)
    }

    /**
     * Saves a recitation formula as a subtitle.
     * @param {string} id The formula's stable identifier.
     */
    function submitPreset(id) {
        subtitleDraft.submitPreset(id)
    }

    SubtitleDraft {
        id: subtitleDraft
        store: workspace.store
        project: workspace.project
        positionUs: workspace.positionUs
        words: wordPicker
        transcript: transcriptComposer
        onSaved: clipId => workspace.saved(clipId)
    }

    ColumnLayout {
        id: workspaceContent
        anchors.fill: parent
        anchors.margins: workspace.footer ? 5 : 8
        spacing: workspace.footer ? 3 : 6

        ScrollView {
            id: contentScroll
            Layout.fillWidth: true
            Layout.fillHeight: true
            contentWidth: availableWidth
            clip: true

            ColumnLayout {
                id: editorContent
                width: contentScroll.availableWidth
                height: Math.max(implicitHeight, contentScroll.availableHeight)
                spacing: 6

                SubtitleActions {
                    id: actions
                    parent: workspace.footer ?? editorContent
                    anchors.top: workspace.footer ? parent.top : undefined
                    anchors.left: workspace.footer ? parent.left : undefined
                    width: parent.width
                    phoneCaptions: Boolean(workspace.footer)
                    submitDock: workspaceContent
                    draftState: subtitleDraft
                    theme: workspace.theme
                    words: wordPicker
                    subtitle: workspace.subtitle
                    selectionEditable: workspace.selectionEditable
                    importAvailable: workspace.importAvailable
                    keyboardActive: workspace.keyboardActive
                    onImportRequested: workspace.importRequested()
                }

                QuranWordPicker {
                    id: wordPicker
                    objectName: "recitationWordPicker"
                    Layout.fillWidth: true
                    Layout.fillHeight: true
                    Layout.preferredHeight: 150
                    visible: workspace.recitation
                    phoneCaptions: Boolean(workspace.footer)
                    store: workspace.store
                    theme: workspace.theme
                    quranFont: workspace.quranFont
                    onContentChanged: workspace.editingFormula = null
                }

                TranscriptComposer {
                    id: transcriptComposer
                    Layout.fillWidth: true
                    Layout.fillHeight: true
                    Layout.minimumHeight: 140
                    visible: !workspace.recitation
                    store: workspace.store
                    theme: workspace.theme
                    quranFont: workspace.quranFont
                    onSubmitRequested: workspace.submit(transcriptComposer.content)
                }

                Label {
                    visible: !workspace.footer || Boolean(workspace.editing)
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

    }
}
