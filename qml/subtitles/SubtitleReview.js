.pragma library

/**
 * @param {string} issue The saved alignment warning.
 * @returns {string} A description readable without the timeline color.
 */
function issueLabel(issue) {
    switch (issue) {
    case "lowConfidence": return qsTrId("segmentation.issue.lowConfidence")
    case "missingWords": return qsTrId("segmentation.issue.missingWords")
    case "unexpectedPassage": return qsTrId("segmentation.issue.unexpectedPassage")
    default: return issue ? qsTrId("segmentation.issue.checkPassage") : ""
    }
}

/**
 * @param {string} issue The saved alignment warning.
 * @returns {boolean} Whether this cue takes precedence over low-confidence matches.
 */
function isHighPriority(issue) {
    return Boolean(issue) && issue !== "lowConfidence"
}

/**
 * @param {string} issue The saved warning, if any.
 * @param {Object} theme The active editor palette.
 * @returns {color} The color used by the clip and its review entry.
 */
function issueColor(issue, theme) {
    return isHighPriority(issue) ? theme.error : issue ? theme.subtitleStart : theme.timelineSubtitle
}
