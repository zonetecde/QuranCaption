pragma ComponentBehavior: Bound

import QtQuick
import QtTest
import "../../qml/components"
import "../../qml/timeline"

Item {
    width: 900
    height: 480

    QtObject {
        id: playback
        property real positionUs: 3000000
        property real durationUs: 14000000
    }

    QtObject {
        id: storeStub
        readonly property var tracks: [{ id: "pictures", kind: "video" }, { id: "sounds", kind: "audio" },
            { id: "captions", kind: "subtitle" }]
        readonly property var clips: [
            { id: "video", trackId: "pictures", assetId: "a", inUs: 1000000, outUs: 8000000 },
            { id: "audio", trackId: "sounds", assetId: "a", inUs: 1000000, outUs: 8000000 },
            { id: "cue", trackId: "captions", audioClipId: "audio", inUs: 1000000, outUs: 8000000 }
        ]
        property var links: []
        property int unlinkCalls: 0
        property bool allowUnlink: true
        property string unbindAnchor

        /** Uses the track ID as the visible mock label. */
        function trackName(id) { return id }
        /** Offers the same unlink command for either member of a linked A/V pair. */
        function clipLinkAction(ids) { return ids.length && links.length ? "unlink" : "" }
        /** Offers the subtitle-specific command on both ends of the attachment. */
        function canUnbindSubtitles(id) { return id !== unbindAnchor && (id === "cue" || id === "audio") }
        /** Records the occurrence under the context menu. */
        function unbindSubtitles(id) { unbindAnchor = id }
        /** Records the unlink request and removes the link only on success. */
        function toggleClipLink(ids) {
            unlinkCalls++
            if (!allowUnlink)
                return false
            links = []
            return true
        }
    }

    TimelineView {
        id: timeline
        anchors.fill: parent
        store: storeStub
        preview: playback
        project: ({ id: "p", tracks: storeStub.tracks, clips: storeStub.clips, avLinks: storeStub.links })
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
        name: "UnlinkSelection"
        when: windowShown

        /** @returns {Array<Object>} Both possible menu anchors and one rejected command. */
        function test_unlinkSelection_data() {
            return [
                { tag: "audio", first: "video", anchor: "audio", succeeds: true },
                { tag: "video", first: "audio", anchor: "video", succeeds: true },
                { tag: "rejected", first: "video", anchor: "audio", succeeds: false }
            ]
        }

        /**
         * Uses the context menu on the linked companion and checks the resulting selection.
         * @param {Object} row Initial selection, context-menu anchor and command result.
         */
        function test_unlinkSelection(row) {
            storeStub.links = [{ audioClipId: "audio", videoClipId: "video" }]
            storeStub.unlinkCalls = 0
            storeStub.allowUnlink = row.succeeds
            const first = findChild(timeline, "moveClip-" + row.first)
            const anchor = findChild(timeline, "moveClip-" + row.anchor)
            const firstClip = findChild(timeline, "timelineClip-" + row.first)
            const anchorClip = findChild(timeline, "timelineClip-" + row.anchor)
            const cue = findChild(timeline, "timelineClip-cue")
            tryVerify(() => first && anchor && first.width > 0 && anchor.width > 0)
            mouseClick(first, first.width / 2, first.height / 2)
            tryVerify(() => firstClip.selected && anchorClip.selected && cue.highlighted)
            compare(cue.border.color, timeline.theme.accent)
            mouseClick(anchor, anchor.width / 2, anchor.height / 2, Qt.RightButton)
            const unlink = findChild(timeline, "unlinkClipMenuItem")
            tryVerify(() => unlink?.visible && unlink.enabled)
            mouseClick(unlink)
            tryCompare(storeStub, "unlinkCalls", 1)
            tryCompare(firstClip, "selected", !row.succeeds)
            compare(anchorClip.selected, true)
            compare(cue.highlighted, !row.succeeds || row.anchor === "audio")
        }

        /** Uses the clicked clip to detach subtitles from either end of the binding. */
        function test_unbindSubtitleMenu() {
            for (const clipId of ["audio", "cue"]) {
                const anchor = findChild(timeline, "moveClip-" + clipId)
                verify(anchor)
                mouseClick(anchor, anchor.width / 2, anchor.height / 2, Qt.RightButton)
                const unbind = findChild(timeline, "unbindAllSubtitlesMenuItem")
                tryVerify(() => unbind?.visible && unbind.enabled)
                mouseClick(unbind)
                tryCompare(storeStub, "unbindAnchor", clipId)
                tryCompare(timeline, "contextMenuOpen", false)
                mouseClick(anchor, anchor.width / 2, anchor.height / 2, Qt.RightButton)
                tryVerify(() => unbind.visible && !unbind.enabled)
                keyClick(Qt.Key_Escape)
                tryCompare(timeline, "contextMenuOpen", false)
            }
        }

        /** Previews the bound subtitle against the audio edge during a trim. */
        function test_boundSubtitleTrimPreview() {
            const cue = findChild(timeline, "timelineClip-cue")
            verify(cue)
            timeline.trimClipIds = ["audio"]
            timeline.editEdge = -1
            timeline.editOffsetUs = 1000000
            compare(cue.startUs, 2000000)
            timeline.editEdge = 1
            timeline.editOffsetUs = -1000000
            compare(cue.endUs, 7000000)
            timeline.trimClipIds = []
            compare(cue.endUs, 8000000)
            timeline.editOffsetUs = 0
        }
    }
}
