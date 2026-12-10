pragma ComponentBehavior: Bound

import QtQuick

QtObject {
    id: review
    signal visited(string clipId)
    required property var trackClips
    readonly property var flagged: trackClips.filter(clip => clip.reviewIssue).sort((a, b) => a.inUs - b.inUs)
    readonly property var pending: flagged.filter(clip => !clip.reviewed)

    /** @param {number} timeUs The playhead destination. @returns {void} */
    function visit(timeUs) {
        // The Qur'an track cannot overlap. Locate the first pending cue that ends after the playhead.
        let left = 0, right = pending.length
        while (left < right) {
            const middle = Math.floor((left + right) / 2)
            if (pending[middle].outUs <= timeUs)
                left = middle + 1
            else
                right = middle
        }
        const cue = pending[left]
        if (!cue || timeUs < cue.inUs)
            return
        visited(cue.id)
    }
}
