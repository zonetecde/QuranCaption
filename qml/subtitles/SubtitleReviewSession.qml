pragma ComponentBehavior: Bound

import QtQuick
import "SubtitleReview.js" as Review

QtObject {
    id: review
    signal visited(string clipId)
    required property var trackClips
    readonly property var pending: trackClips.filter(clip => clip.reviewIssue && !clip.reviewed)
        .sort((a, b) => Number(Review.isHighPriority(b.reviewIssue)) - Number(Review.isHighPriority(a.reviewIssue))
            || a.inUs - b.inUs)
    readonly property var activeClips: pending.length && Review.isHighPriority(pending[0].reviewIssue)
        ? pending.filter(clip => Review.isHighPriority(clip.reviewIssue)) : pending

    /** @param {number} timeUs The playhead destination. @returns {void} */
    function visit(timeUs) {
        // The Qur'an track cannot overlap. Locate the first pending cue that ends after the playhead.
        let left = 0, right = activeClips.length
        while (left < right) {
            const middle = Math.floor((left + right) / 2)
            if (activeClips[middle].outUs <= timeUs)
                left = middle + 1
            else
                right = middle
        }
        const cue = activeClips[left]
        if (!cue || timeUs < cue.inUs)
            return
        visited(cue.id)
    }
}
