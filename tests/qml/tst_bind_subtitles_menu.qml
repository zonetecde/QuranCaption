pragma ComponentBehavior: Bound

import QtQuick
import QtTest
import "../../qml/components"
import "../../qml/timeline"

TimelineView {
    id: timeline
    width: 900
    height: 480
    property bool bound: false
    store: ({
        trackName: id => id,
        clipLinkAction: () => "",
        canBindSubtitles: ids => !timeline.bound && ids.includes("audio") && ids.includes("cue"),
        bindSubtitles: () => timeline.bound = true,
        canUnbindSubtitles: id => id === "audio" || id === "existing" || (timeline.bound && id === "cue")
    })
    preview: ({positionUs: 0, durationUs: 14000000})
    project: ({
        id: "p", tracks: [{id: "a", kind: "audio"}, {id: "s", kind: "subtitle"}],
        clips: [{id: "audio", trackId: "a", assetId: "asset", inUs: 1000000, outUs: 8000000},
                {id: "cue", trackId: "s", inUs: 1000000, outUs: 4000000},
                {id: "existing", trackId: "s", audioClipId: "audio", inUs: 4000000, outUs: 7000000}]
    })
    assets: []
    compact: false
    canvas: ({fpsNum: 30, fpsDen: 1})
    linkSequence: "Ctrl+L"
    deleteSequence: "Delete"
    backspaceSequence: "Backspace"
    linkShortcutText: "Ctrl+L"
    deleteShortcutText: "Delete"
    theme: AppTheme {}

    TestCase {
        name: "BindSubtitlesMenu"
        when: windowShown

        /** Switches the same menu row to Bind for a mixed selection, then back to Unbind. */
        function test_bindSelectedSubtitles() {
            const audio = findChild(timeline, "moveClip-audio")
            const cue = findChild(timeline, "moveClip-cue")
            const existing = findChild(timeline, "moveClip-existing")
            mouseClick(audio, audio.width / 2, audio.height / 2, Qt.RightButton)
            const action = findChild(timeline, "unbindAllSubtitlesMenuItem")
            tryVerify(() => action?.visible && action.enabled)
            keyClick(Qt.Key_Escape)
            tryCompare(timeline, "contextMenuOpen", false)

            mouseClick(existing, existing.width / 2, existing.height / 2, Qt.LeftButton, Qt.ControlModifier)
            mouseClick(cue, cue.width / 2, cue.height / 2, Qt.LeftButton, Qt.ControlModifier)
            mouseClick(audio, audio.width / 2, audio.height / 2, Qt.RightButton)
            tryCompare(action, "objectName", "bindSubtitlesMenuItem")
            verify(action.visible && action.enabled && !findChild(timeline, "unbindAllSubtitlesMenuItem"))
            mouseClick(action)
            tryCompare(timeline, "bound", true)
            tryCompare(timeline, "contextMenuOpen", false)
            mouseClick(audio, audio.width / 2, audio.height / 2, Qt.RightButton)
            tryCompare(action, "objectName", "unbindAllSubtitlesMenuItem")
            verify(action.visible && action.enabled && !findChild(timeline, "bindSubtitlesMenuItem"))
        }
    }
}
