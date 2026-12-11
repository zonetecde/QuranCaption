pragma ComponentBehavior: Bound

import QtTest
import "../../qml/subtitles"

TestCase {
    name: "SubtitleReviewSession"

    SubtitleReviewSession {
        id: review
        onVisited: id => trackClips = trackClips.map(clip => clip.id === id ? Object.assign({}, clip, {reviewed: true}) : clip)
        trackClips: [
            {id: "last", inUs: 410, outUs: 490, reviewIssue: "unexpectedPassage"},
            {id: "late", inUs: 300, outUs: 400, reviewIssue: "missingWords"},
            {id: "early", inUs: 100, outUs: 200, reviewIssue: "lowConfidence"},
            {id: "ok", inUs: 200, outUs: 300}
        ]
    }

    /** Visits only the cue containing the seek destination and restores progress per project. @returns {void} */
    function test_visitAndReopen() {
        const original = review.trackClips
        compare(review.pending.map(clip => clip.id), ["late", "last", "early"])
        review.visit(100)
        review.visit(99)
        review.visit(200)
        compare(review.pending.length, 3)
        review.visit(399)
        review.visit(150)
        compare(review.activeClips.map(clip => clip.id), ["last"])
        review.visit(410)
        compare(review.pending.map(clip => clip.id), ["early"])
        review.visit(100)
        review.visit(150)
        compare(review.pending.length, 0)
        const updated = review.trackClips
        review.trackClips = original
        compare(review.pending.length, 3)
        review.trackClips = updated
        compare(review.pending.length, 0)
    }
}
