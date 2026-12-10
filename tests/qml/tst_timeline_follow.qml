pragma ComponentBehavior: Bound

import QtQuick
import QtTest
import "../../qml/components"
import "../../qml/editor"

Item {
    id: screen
    width: 900
    height: 620

    QtObject {
        id: playback
        property real positionUs: 0
        property real durationUs: 120000000
        property bool playing: false
        /** @param {Object} sink Video sink supplied by the monitor. */
        function setVideoSink(sink) {}
        /** @param {number} timeUs The requested sequence position. */
        function seek(timeUs) { positionUs = timeUs }
        /** Toggles playback and lets the test timer advance its position. */
        function togglePlayback() { playing = !playing }
    }

    Timer {
        running: playback.playing
        interval: 30
        repeat: true
        onTriggered: playback.positionUs += 137000
    }

    EditorView {
        id: editor
        anchors.fill: parent
        theme: AppTheme {}
        store: ({ trackName: id => id })
        preview: playback
        project: ({
            id: "p", title: "Test", canvas: { width: 1280, height: 720 },
            tracks: [{ id: "v", kind: "video" },
                ...Array.from({ length: 10 }, (_, i) => ({ id: "a" + i, kind: "audio" }))],
            clips: [{ id: "c", trackId: "v", inUs: 0, outUs: 120000000 }]
        })
    }

    TestCase {
        name: "TimelineFollow"
        when: windowShown

        /** Resets the reader and the scroll offset before each test. */
        function init() {
            playback.playing = false
            playback.seek(0)
            findChild(editor, "timelineScroll").contentX = 0
            editor.forceActiveFocus()
        }

        /** Covers the shortcuts, the monitor buttons, playback ticks and the seek slider. */
        function test_transportControls() {
            const scroll = findChild(editor, "timelineScroll")
            const slider = findChild(editor, "playbackPosition")
            const playhead = findChild(editor, "timelinePlayhead")
            tryVerify(() => slider.visible && slider.width > 0)
            const scale = scroll.pixelsPerSecond
            keyClick(Qt.Key_Right)
            compare(playback.positionUs, 3000000)
            fuzzyCompare(scroll.contentX, 3 * scale, 0.5)
            mouseClick(findChild(editor, "nextFrameButton"))
            compare(playback.positionUs, 6000000)
            fuzzyCompare(scroll.contentX, 6 * scale, 0.5)
            keyClick(Qt.Key_Left)
            compare(playback.positionUs, 3000000)
            fuzzyCompare(scroll.contentX, 3 * scale, 0.5)
            mouseClick(findChild(editor, "previousFrameButton"))
            compare(playback.positionUs, 0)
            compare(scroll.contentX, 0)

            mouseClick(findChild(editor, "playbackButton"))
            tryVerify(() => playback.positionUs >= 411000)
            compare(scroll.contentX, 0)
            verify(playhead.visible)
            mouseClick(findChild(editor, "playbackButton"))
            const pausedPosition = playback.positionUs
            mouseClick(slider, Math.round(slider.width * 0.6), Math.round(slider.height / 2))
            verify(playback.positionUs > 1000000)
            fuzzyCompare(scroll.contentX, (playback.positionUs - pausedPosition) / 1000000 * scale, 0.5)
        }

        /** Checks the playback threshold and subsequent pixel-for-pixel follow at two zoom levels. */
        function test_playbackThreshold() {
            const scroll = findChild(editor, "timelineScroll")
            const width = scroll.width - scroll.gutterWidth
            const anchor = Math.min(width - 1, Math.max(width / 4, scroll.Window.window.width / 2 - 300 - scroll.gutterWidth))
            for (const zoom of [1, 2]) {
                scroll.zoomLevel = zoom
                scroll.contentX = 0
                playback.playing = true
                playback.seek((anchor - 2) * 1000000 / scroll.pixelsPerSecond)
                compare(scroll.contentX, 0)
                playback.seek((anchor + 32) * 1000000 / scroll.pixelsPerSecond)
                fuzzyCompare(scroll.contentX, 32, 0.5)
                playback.playing = false
            }
            scroll.zoomLevel = 1
        }

        /** Ctrl+wheel preserves the time under the pointer even when the tracks can scroll both ways. */
        function test_zoomOverScrollableTracks() {
            const scroll = findChild(editor, "timelineScroll")
            const audio = scroll.groupFor("audio")
            const x = Math.round(scroll.gutterWidth + (scroll.width - scroll.gutterWidth) * 0.7)
            const y = Math.floor(audio.height / 2)
            scroll.contentX = 120
            audio.contentY = 50
            verify(audio.contentHeight - audio.height > audio.contentY)
            const anchorUs = scroll.timeAt(scroll.contentX + x)
            const initialZoom = scroll.zoomLevel
            for (const [delta, factor] of [[-120, 0.8], [120, 1]]) {
                mouseWheel(audio, x, y, 0, delta, Qt.NoButton, Qt.ControlModifier)
                fuzzyCompare(scroll.zoomLevel, initialZoom * factor, 0.001)
                fuzzyCompare(scroll.timeAt(scroll.contentX + x), anchorUs, 500000 / scroll.pixelsPerSecond)
                compare(audio.contentY, 50)
                verify(!audio.moving)
            }
        }

        /** Keeps the local ruler drag stable and recenters after browsing away. */
        function test_rulerAndManualPan() {
            const scroll = findChild(editor, "timelineScroll")
            const playhead = findChild(editor, "timelinePlayhead")
            const x = scroll.gutterWidth + 100
            const y = Math.floor(scroll.rulerHeight / 2)

            mousePress(scroll, x, y)
            mouseMove(scroll, x + 24, y, 20, Qt.LeftButton)
            mouseRelease(scroll, x + 24, y)
            compare(scroll.contentX, 0)
            fuzzyCompare(playback.positionUs, scroll.timeAt(x + 24), 10000)

            playback.seek(20000000)
            scroll.contentX = scroll.contentWidth - scroll.width
            compare(playback.positionUs, 20000000)
            keyClick(Qt.Key_Right)
            fuzzyCompare(playhead.mapToItem(scroll, 0, 0).x, (scroll.gutterWidth + scroll.width) / 2, 0.5)
            playback.seek(playback.durationUs)
            verify(scroll.contentX <= scroll.contentWidth - scroll.width)
        }
    }
}
