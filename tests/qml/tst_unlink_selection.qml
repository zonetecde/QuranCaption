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
        readonly property var tracks: [{ id: "pictures", kind: "video" }, { id: "sounds", kind: "audio" }]
        readonly property var clips: [
            { id: "video", trackId: "pictures", assetId: "a", inUs: 1000000, outUs: 8000000 },
            { id: "audio", trackId: "sounds", assetId: "a", inUs: 1000000, outUs: 8000000 }
        ]
        property var links: []
        property int unlinkCalls: 0
        property bool allowUnlink: true

        /** Uses the track ID as the visible mock label. */
        function trackName(id) { return id }
        /** Offers the same unlink command for either member of a linked A/V pair. */
        function clipLinkAction(ids) { return ids.length && links.length ? "unlink" : "" }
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
            tryVerify(() => first && anchor && first.width > 0 && anchor.width > 0)
            mouseClick(first, first.width / 2, first.height / 2)
            tryVerify(() => firstClip.selected && anchorClip.selected)
            mouseClick(anchor, anchor.width / 2, anchor.height / 2, Qt.RightButton)
            const unlink = findChild(timeline, "unlinkClipMenuItem")
            tryVerify(() => unlink?.visible && unlink.enabled)
            mouseClick(unlink)
            tryCompare(storeStub, "unlinkCalls", 1)
            tryCompare(firstClip, "selected", !row.succeeds)
            compare(anchorClip.selected, true)
        }
    }
}
