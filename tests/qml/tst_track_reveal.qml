pragma ComponentBehavior: Bound

import QtQuick
import QtTest
import "../../qml/components"
import "../../qml/timeline"

Item {
    width: 900
    height: 300

    QtObject {
        id: playback
        property real positionUs: 3000000
        property real durationUs: 12000000
    }

    QtObject {
        id: storeStub
        readonly property int subtitleCount: 9
        readonly property var initialTracks: [
            ...Array.from({ length: subtitleCount }, (_, index) => ({ id: "s" + index, kind: "subtitle" })),
            ...Array.from({ length: 5 }, (_, index) => ({ id: "v" + index, kind: "video" })),
            ...Array.from({ length: 5 }, (_, index) => ({ id: "a" + index, kind: "audio" }))
        ]
        property var currentProject: ({ id: "p", tracks: initialTracks })
        property string target: "s0"
        /** @param {number} start Cue start. @param {number} end Cue end. @param {string} selected Explicit track.
         * @returns {string} The selected lane or the fixture's automatic placement. */
        function previewSubtitleTrack(start, end, selected) { return selected || target }
        /** Uses the track ID as the visible mock label. */
        function trackName(id) { return id }
        /** Appends the new track in manifest order, as the project store does. */
        function addTrack(kind) {
            currentProject = { id: "p", tracks: [...initialTracks, { id: "new", kind }] }
            return true
        }
    }

    TimelineView {
        id: timeline
        anchors.fill: parent
        store: storeStub
        preview: playback
        project: storeStub.currentProject
        assets: []
        compact: false
        canvas: ({ fpsNum: 30, fpsDen: 1 })
        linkSequence: "Ctrl+L"
        deleteSequence: "Delete"
        backspaceSequence: "Backspace"
        linkShortcutText: "Ctrl+L"
        deleteShortcutText: "Delete"
        theme: AppTheme {}
    }

    TestCase {
        name: "TrackReveal"
        when: windowShown

        /** Checks automatic reveal, manual scrolling and selection color on a crowded timeline. */
        function test_draftTarget() {
            const group = timeline.timeline.groupFor("subtitle")
            const audio = timeline.timeline.groupFor("audio")
            group.contentY = 0
            audio.contentY = 30
            timeline.nextSubtitleStartUs = 0
            timeline.subtitleDraft = {kind: "freeText", text: "Draft"}
            const header = findChild(timeline, "timelineTrack-s0")
            tryCompare(header.border, "color", timeline.theme.subtitleTarget)
            const lane = group.visualLanes.find(row => row.id === "s0")
            tryCompare(group, "contentY", lane.bottom - group.height)
            mouseClick(header, 10, 10)
            tryCompare(header.border, "color", timeline.theme.accent)
            group.contentY = 0
            playback.positionUs += 100000
            wait(30)
            compare(group.contentY, 0)
            timeline.timeline.selection.clear()
            group.contentY = lane.top
            storeStub.target = "draft-subtitle-track"
            const newLane = () => findChild(timeline, "dropPreviewTrack-draft-subtitle-track")
            tryVerify(() => newLane()?.visible)
            tryCompare(group, "contentY", 0)
            compare(newLane().border.color, timeline.theme.subtitleTarget)
            compare(header.border.color, timeline.theme.line)
            compare(audio.contentY, 30)
            timeline.subtitleDraft = null
            timeline.nextSubtitleStartUs = -1
            tryVerify(() => !newLane())
        }

        /** @returns {Array<Object>} Rows above, within or below the visible viewport. */
        function test_revealTrack_data() {
            return [
                { tag: "videoAboveViewport", kind: "video", alreadyVisible: false },
                { tag: "videoAlreadyVisible", kind: "video", alreadyVisible: true },
                { tag: "audioBelowViewport", kind: "audio", alreadyVisible: false },
                { tag: "subtitleAboveViewport", kind: "subtitle", alreadyVisible: false }
            ]
        }

        /**
         * Adds a track from the toolbar and checks the minimum vertical scroll.
         * @param {Object} row Track kind and whether its future row starts in view.
         */
        function test_revealTrack(row) {
            storeStub.currentProject = { id: "p", tracks: storeStub.initialTracks }
            const scroll = findChild(timeline, "timelineScroll")
            const group = scroll.groupFor(row.kind)
            const other = scroll.groupFor(row.kind === "audio" ? "video" : "audio")
            const tracksButton = findChild(timeline, "timelineTracksButton")
            const rowIndex = row.kind === "subtitle" ? 0
                : row.kind === "video" ? storeStub.subtitleCount : group.lanes.length
            const top = rowIndex * scroll.trackHeight
            const bottom = top + scroll.trackHeight
            const initialY = row.alreadyVisible ? bottom - group.height + 5
                : row.kind === "audio" ? scroll.trackHeight : top + scroll.trackHeight
            group.contentY = initialY
            other.contentY = 30
            mouseClick(tracksButton)
            const item = findChild(timeline, "add" + row.kind[0].toUpperCase() + row.kind.slice(1) + "TrackMenuItem")
            tryVerify(() => item?.visible)
            if (row.kind === "subtitle")
                compare(item.text, "Add Subtitle Track")
            mouseClick(item)
            tryVerify(() => Boolean(findChild(timeline, "timelineTrack-new")))
            let settled = false
            Qt.callLater(() => { settled = true })
            tryVerify(() => settled)
            const expectedY = row.alreadyVisible ? initialY : row.kind === "audio" ? bottom - group.height : top
            tryCompare(group, "contentY", expectedY, 1000)
            compare(other.contentY, 30)
        }
    }
}
