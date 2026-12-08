pragma ComponentBehavior: Bound

import QtQuick
import QtTest
import "../../qml/components"
import "../../qml/timeline"

Item {
    id: scene
    width: 480
    height: 140
    property var commit: null

    QtObject {
        id: storeStub

        /**
         * Supplies a range wide enough for a trim in the test fixture.
         * @returns {Object} The legal timeline bounds and affected clips.
         */
        function trimBounds() {
            return { minUs: 0, maxUs: 7000000, clipIds: ["c"] }
        }
    }

    TimelineClip {
        id: clip
        store: storeStub
        theme: AppTheme {}
        compact: false
        selected: true
        selectionIds: ["c"]
        clipData: ({ id: "c", inUs: 1000000, outUs: 4000000 })
        assetName: "Sample"
        kind: "video"
        height: 44
        editEdge: 0
        offsetUs: 0
        pointerRegion: scene
        pointerBoundaryX: 0
        gutterWidth: 0
        inViewport: true
        pixelsPerSecond: 100
        timelineMedia: null
        sourceDurationUs: 7000000
        viewportStartUs: 0
        viewportEndUs: sourceDurationUs
        onEditCommitted: (edge, deltaUs) => scene.commit = { edge, deltaUs }
    }

    TestCase {
        name: "TimelineTrimFeedback"
        when: windowShown

        /** Shows only the trim edge under the pointer, even for a selected clip. */
        function test_hoverFollowsEdge() {
            const start = findChild(clip, "trimStart-c")
            const end = findChild(clip, "trimEnd-c")
            const startIndicator = findChild(start, "trimIndicator")
            const endIndicator = findChild(end, "trimIndicator")
            verify(startIndicator && endIndicator)

            mouseMove(clip, clip.width / 2, clip.height / 2)
            compare(startIndicator.visible, false)
            compare(endIndicator.visible, false)
            mouseMove(start, start.width / 2, start.height / 2)
            tryCompare(startIndicator, "visible", true)
            compare(endIndicator.visible, false)
            mouseMove(end, end.width / 2, end.height / 2)
            tryCompare(startIndicator, "visible", false)
            compare(endIndicator.visible, true)
        }

        /** Keeps the pressed edge apparent until the existing trim gesture commits. */
        function test_dragKeepsActiveEdge() {
            const end = findChild(clip, "trimEnd-c")
            const endIndicator = findChild(end, "trimIndicator")
            verify(endIndicator)

            const x = end.width / 2
            const y = end.height / 2
            mousePress(end, x, y)
            mouseMove(end, x - 20, y, 25, Qt.LeftButton)
            compare(endIndicator.visible, true)
            mouseRelease(end, x - 20, y)
            tryCompare(endIndicator, "visible", false)
            compare(scene.commit, { edge: 1, deltaUs: -200000 })
        }

        /** Releases the active indicator after a touch trims the other edge. */
        function test_touchTrim() {
            const start = findChild(clip, "trimStart-c")
            const startIndicator = findChild(start, "trimIndicator")
            verify(startIndicator)

            mouseMove(scene, 10, 90)
            const x = start.width / 2
            const y = start.height / 2
            const touch = touchEvent(start)
            touch.press(0, start, x, y).commit()
            compare(startIndicator.visible, true)
            touch.move(0, start, x + 20, y).commit()
            touch.release(0, start, x + 20, y).commit()
            tryCompare(startIndicator, "visible", false)
            compare(scene.commit, { edge: -1, deltaUs: 200000 })
        }
    }
}
