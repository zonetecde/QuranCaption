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
 * @param {string} issue The saved warning, if any.
 * @param {Object} theme The active editor palette.
 * @returns {color} The color used by the clip and its review entry.
 */
function issueColor(issue, theme) {
    return issue === "lowConfidence" ? theme.subtitleStart : issue ? theme.error : theme.timelineSubtitle
}
