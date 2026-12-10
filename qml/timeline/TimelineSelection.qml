pragma ComponentBehavior: Bound

import QtQuick

QtObject {
    id: selection

    required property var store
    required property var clipsById
    required property var links
    required property var lanes

    property var explicitIds: []
    property string lastSelectedId
    property string trackId
    readonly property var selectedTrack: trackId ? lanes.find(lane => lane.id === trackId) : null
    readonly property var clipIds: explicitIds.filter(id => Boolean(clipsById[id]))
    readonly property var groupsByClip: {
        const byClip = Object.create(null)
        for (const link of links) {
            const members = Array.from(link.clipIds || [link.audioClipId, link.videoClipId])
            for (const id of members)
                byClip[id] = members
        }
        return byClip
    }
    readonly property var selectedById: {
        const selected = Object.create(null)
        for (const id of clipIds) {
            for (const member of membersOf(id))
                selected[member] = true
        }
        return selected
    }
    readonly property string linkAction: links && clipIds.length ? store.clipLinkAction(clipIds) : ""

    /**
     * Finds the linked selection unit for a clip.
     * @param {string} clipId The clip occurrence.
     * @returns {Array<string>} All included members, including the clip itself.
     */
    function membersOf(clipId) {
        return groupsByClip[clipId] || [clipId]
    }

    /**
     * Selects a clip or toggles its linked group with a modifier.
     * @param {string} clipId The clip occurrence.
     * @param {boolean} additive Whether the selection should be toggled.
     * @param {boolean} preserve Whether pressing an existing selection should retain it.
     */
    function select(clipId, additive, preserve) {
        trackId = ""
        if (additive) {
            const group = membersOf(clipId)
            explicitIds = selectedById[clipId]
                ? clipIds.filter(id => !group.includes(id)) : clipIds.concat(clipId)
        } else if (!preserve || !selectedById[clipId]) {
            explicitIds = [clipId]
        }
        if (selectedById[clipId])
            lastSelectedId = clipId
    }

    /**
     * Selects a lane independently of the clip and linked-clip selection.
     * @param {string} id The committed track ID.
     */
    function selectTrack(id) {
        explicitIds = []
        trackId = id
    }

    /** Clears the selection without changing project history. */
    function clear() {
        explicitIds = []
        trackId = ""
    }

    /** Deletes the selected track or clips through the project history. */
    function remove() {
        if (selectedTrack ? !selectedTrack.locked && !selectedTrack.quran && store.removeTrack(trackId)
                          : clipIds.length && store.removeClips(clipIds))
            clear()
    }

    /** Keeps only the active clip selected after a successful unlink. */
    function toggleLink() {
        if (!linkAction)
            return
        const activeId = selectedById[lastSelectedId] ? lastSelectedId : clipIds[0]
        const retained = linkAction === "unlink" ? [activeId] : Object.keys(selectedById)
        if (store.toggleClipLink(clipIds))
            explicitIds = retained
    }
}
