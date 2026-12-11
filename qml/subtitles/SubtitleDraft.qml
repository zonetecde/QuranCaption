pragma ComponentBehavior: Bound

import QtQuick

QtObject {
    id: state

    required property var store
    required property var project
    required property real positionUs
    required property bool placementAvailable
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
    readonly property bool canSave: Boolean(draft && store?.appendSubtitleContent && (editing || placementAvailable))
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

    /** @returns {string} The reason the pending subtitle cannot be placed. */
    function placementHint() {
        if (!draft)
            return qsTrId("editor.subtitle.invalid")
        const endUs = Math.round(positionUs)
        const startUs = nextStartUs
        if (endUs <= startUs)
            return qsTrId("editor.subtitle.playheadAfterStart")

        const trackId = project.quranTrackId || selectedTrackId
        const track = Array.from(project.tracks || []).find(item => item.id === trackId)
        if (track?.locked)
            return qsTrId("editor.timeline.trackLocked")
        if (track && track.kind !== "subtitle")
            return qsTrId("editor.subtitle.selectSubtitleTrack")
        if (trackId && Array.from(project.clips || []).some(clip => clip.trackId === trackId
                && clip.content?.kind && clip.inUs < endUs && clip.outUs > startUs))
            return qsTrId("editor.subtitle.placementOverlapTooltip")
        return qsTrId("editor.timeline.error")
    }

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
