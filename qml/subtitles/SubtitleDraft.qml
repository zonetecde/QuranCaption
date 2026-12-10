pragma ComponentBehavior: Bound

import QtQuick

QtObject {
    id: state

    required property var store
    required property var project
    required property real positionUs
    property string selectedTrackId
    required property var words
    required property var transcript

    property var editing: null
    property var editingFormula: null
    property real markedStartUs: -1
    property string lastPlacedCueId

    readonly property string projectId: project.id || ""
    readonly property bool recitation: project.initialWorkflow === "recitation"
    readonly property var draft: recitation ? editingFormula || words.content : transcript.content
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
            : store.appendSubtitleContent(content, Math.round(positionUs), nextStartUs, selectedTrackId)
        if (!clipId)
            return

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
}
