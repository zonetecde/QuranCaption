pragma ComponentBehavior: Bound

import QtQuick
import ".."

MouseArea {
    id: scrubArea

    required property var timeline
    required property var preview
    required property TimelineSelection selection
    required property real rulerHeight
    objectName: "timelineScrubArea"
    width: scrubArea.timeline.contentWidth
    height: Math.max(scrubArea.timeline.contentHeight, scrubArea.timeline.height)
    acceptedButtons: Qt.LeftButton
    preventStealing: scrubbing
    property bool scrubbing: false

    /**
     * Updates the playhead from the pointer without editing any clips.
     * @param {number} contentX Pointer position in timeline content.
     */
    function scrub(contentX) {
        if (contentX >= scrubArea.timeline.contentX + scrubArea.timeline.gutterWidth)
            preview.seek(scrubArea.timeline.timeAt(contentX))
    }

    onPressed: mouse => {
        if (mouse.x < scrubArea.timeline.contentX + scrubArea.timeline.gutterWidth) {
            mouse.accepted = false
            return
        }
        scrubbing = mouse.source === Qt.MouseEventNotSynthesized
        if (scrubbing) {
            if (mouse.y >= rulerHeight)
                selection.clear()
            scrub(mouse.x)
        }
    }
    onPositionChanged: mouse => {
        if (pressed && scrubbing)
            scrub(mouse.x)
    }
    onReleased: scrubbing = false
    onCanceled: scrubbing = false
    onClicked: mouse => {
        if (mouse.source !== Qt.MouseEventNotSynthesized) {
            if (mouse.y >= rulerHeight)
                selection.clear()
            scrub(mouse.x)
        }
    }
}
