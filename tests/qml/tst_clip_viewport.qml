pragma ComponentBehavior: Bound

import QtQuick
import QtTest
import "../../qml/components"
import "../../qml/timeline"

TimelineView {
    id: view
    width: 900
    height: 360
    store: ({ trackName: id => id, clipLinkAction: () => "" })
    preview: ({ positionUs: 0, durationUs: 120000000 })
    project: ({
        id: "p", tracks: [{ id: "s", kind: "subtitle" }],
        clips: [{ id: "first", trackId: "s", inUs: 0, outUs: 2000000 },
                { id: "later", trackId: "s", inUs: 70000000, outUs: 72000000 }]
    })
    assets: []
    compact: false
    canvas: ({ fpsNum: 30, fpsDen: 1 })
    linkSequence: "Ctrl+L"
    linkShortcutText: "Ctrl+L"
    deleteSequence: "Delete"
    backspaceSequence: "Backspace"
    deleteShortcutText: "Delete"
    theme: AppTheme {}

    TestCase {
        name: "TimelineClipViewport"
        when: windowShown

        /** Checks lazy clip creation during scrolling and retention during selection. @returns {void} */
        function test_scrollToDistantClip() {
            const scroll = view.timeline
            verify(findChild(view, "timelineClip-first"))
            verify(!findChild(view, "timelineClip-later"))
            scroll.contentX = 65 * scroll.pixelsPerSecond
            tryVerify(() => !findChild(view, "timelineClip-first"))
            const later = findChild(view, "moveClip-later")
            verify(later)
            mouseClick(later)
            tryCompare(view, "hasClipSelection", true)
            scroll.contentX = 0
            verify(findChild(view, "moveClip-later") === later)
            scroll.selection.clear()
            tryVerify(() => !findChild(view, "timelineClip-later"))
            verify(findChild(view, "timelineClip-first"))
        }
    }
}
