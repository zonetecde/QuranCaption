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
    property bool manual: true
    property bool placementAvailable: true
    property real tabHeight: 0
    property string quranFont
    property alias showTranslation: wordPicker.showTranslation
    property alias showTransliteration: wordPicker.showTransliteration
    property Item footer
    readonly property Item previewSlot: wordPicker.previewSlot
    readonly property real footerHeight: manual && footer ? actions.implicitHeight : 0
    property alias editing: subtitleDraft.editing
    property alias selectedTrackId: subtitleDraft.selectedTrackId
    property alias editingFormula: subtitleDraft.editingFormula
    property alias markedStartUs: subtitleDraft.markedStartUs
    property alias lastPlacedCueId: subtitleDraft.lastPlacedCueId

    readonly property alias projectId: subtitleDraft.projectId
    readonly property alias recitation: subtitleDraft.recitation
    readonly property alias draft: subtitleDraft.draft
    readonly property bool inputActive: visible && (wordPicker.inputActive || transcriptComposer.inputActive || actions.menuVisible)
    readonly property bool keyboardActive: visible && manual && shortcutsEnabled && !inputActive
    readonly property alias nextStartUs: subtitleDraft.nextStartUs

    signal saved(string clipId)
    signal importRequested()
    /** Clears the cue draft and resets both input workflows. */
    readonly property var resetDraft: subtitleDraft.resetDraft
    /** Opens the selected timeline cue for editing. */
    readonly property var editCue: subtitleDraft.editCue
    /** Finishes editing the selected cue. */
    readonly property var cancelEdit: subtitleDraft.cancelEdit
    /** @param {Object} content The Quran range, preset, or transcript to save. */
    readonly property var submit: subtitleDraft.submit
    /** @param {string} id The stable identifier of the recitation formula to save. */
    readonly property var submitPreset: subtitleDraft.submitPreset

    SubtitleDraft {
        id: subtitleDraft
        store: workspace.store
        project: workspace.project
        positionUs: workspace.positionUs
        placementAvailable: workspace.placementAvailable
        words: wordPicker
        transcript: transcriptComposer
        onSaved: clipId => workspace.saved(clipId)
    }

    ColumnLayout {
        id: workspaceContent
        visible: workspace.manual
        anchors.fill: parent
        anchors.margins: workspace.footer ? 5 : 8
        anchors.topMargin: anchors.margins + workspace.tabHeight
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

                GridLayout {
                    id: actionHeader
                    visible: !workspace.footer
                    Layout.fillWidth: true
                    columns: workspace.recitation && width >= 780 ? 3 : width < 360 ? 1 : 2
                }
                SubtitleActions {
                    id: actions
                    visible: workspace.manual
                    parent: workspace.footer ?? actionHeader
                    anchors.top: workspace.footer ? parent.top : undefined
                    anchors.left: workspace.footer ? parent.left : undefined
                    anchors.right: workspace.footer ? parent.right : undefined
                    phoneCaptions: Boolean(workspace.footer)
                    submitDock: actionHeader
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
                    editing: Boolean(workspace.editing)
                    verseDock: !workspace.footer && actionHeader.columns === 3 ? actionHeader : null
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
                    visible: Boolean(workspace.editing)
                    Layout.fillWidth: true
                    text: workspace.editingFormula
                        ? workspace.store.subtitleText(workspace.editingFormula)
                        : qsTrId("editor.subtitle.editingSelection")
                    color: workspace.theme.muted
                    wrapMode: Text.Wrap
                }
            }
        }
    }
}
