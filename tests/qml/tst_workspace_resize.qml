pragma ComponentBehavior: Bound

import QtQuick
import QtTest
import "../../qml/components"
import "../../qml/editor"

Item {
    id: suite
    width: 1100
    height: 720
    property var project: ({ id: "p", title: "Test", initialWorkflow: "recitation" })

    QtObject {
        id: playback
        property real positionUs
        property real durationUs
        property bool playing
        /** @param {Object} sink Video sink supplied by the program monitor. */
        function setVideoSink(sink) {}
    }

    EditorView {
        id: editor
        anchors.fill: parent
        theme: AppTheme {}
        store: ({ trackName: id => id })
        preview: playback
        project: suite.project
    }

    TestCase {
        name: "WorkspaceResize"
        when: windowShown

        /** @param {string} name Object name of the workflow tab to activate. */
        function openTab(name) {
            mouseClick(findChild(editor, name))
        }

        /**
         * @param {string} name Object name of the splitter handle.
         * @param {number} dx Horizontal drag distance.
         * @param {number} dy Vertical drag distance.
         */
        function resize(name, dx, dy) {
            const handle = findChild(editor, name)
            verify(handle?.visible)
            const point = handle.mapToItem(editor, handle.width / 2, handle.height / 2)
            mousePress(editor, point.x, point.y)
            mouseMove(editor, point.x + dx, point.y + dy, 30, Qt.LeftButton)
            mouseRelease(editor, point.x + dx, point.y + dy)
        }

        /** Exercises the same vertical split in both editing tabs. */
        function test_desktopPanes() {
            const timeline = findChild(editor, "timeline")
            const monitor = findChild(editor, "monitor")
            const media = findChild(editor, "mediaBin")
            const inspector = findChild(editor, "inspector")
            const transitions = findChild(editor, "editorTransitionPane")
            const monitorPane = monitor.parent
            const timelinePane = timeline.parent
            tryVerify(() => timeline.height >= suite.height * 0.39)
            verify(transitions?.visible)
            compare(timeline.mapToItem(editor, 0, 0).x, monitor.mapToItem(editor, 0, 0).x)
            compare(transitions.mapToItem(editor, 0, 0).y, timeline.mapToItem(editor, 0, 0).y)
            const mediaWidth = media.width
            const inspectorWidth = inspector.width
            const rightEdge = inspector.mapToItem(editor, inspector.width, 0).x
            resize("editorLeadingDivider", 55, 0)
            tryVerify(() => media.width > mediaWidth)
            compare(transitions.width, media.width)
            compare(timeline.mapToItem(editor, 0, 0).x, monitor.mapToItem(editor, 0, 0).x)
            tryVerify(() => inspector.mapToItem(editor, inspector.width, 0).x === rightEdge)
            resize("editorTrailingDivider", -50, 0)
            tryVerify(() => inspector.width > inspectorWidth)
            const timelineHeight = timeline.height
            const monitorHeight = monitor.height
            resize("editorTransitionDivider", 0, -55)
            tryVerify(() => timeline.height > timelineHeight && monitor.height < monitorHeight)
            compare(transitions.height, timeline.height)
            compare(media.height, monitor.height)
            const resizedTimelineHeight = timeline.height

            openTab("subtitlesEditorTab")
            const subtitles = findChild(editor, "subtitlesWorkspace")
            const left = findChild(editor, "subtitlesLeftPane")
            const right = findChild(editor, "subtitlesRightPane")
            tryVerify(() => subtitles.visible && !monitor.visible && left?.visible && right?.visible)
            compare(monitor.parent, monitorPane)
            compare(timeline.parent, timelinePane)
            compare(subtitles.parent, monitorPane)
            verify(!findChild(monitor, "programCanvas").visible)
            compare(subtitles.mapToItem(editor, 0, 0).x, timeline.mapToItem(editor, 0, 0).x)
            compare(timeline.height, resizedTimelineHeight)
            const subtitleWidth = subtitles.width
            resize("editorLeadingDivider", 38, 0)
            tryVerify(() => subtitles.width < subtitleWidth)
            const rightWidth = right.width
            resize("editorTrailingDivider", -30, 0)
            tryVerify(() => right.width > rightWidth)
            resize("editorTimelineDivider", 0, 45)
            tryVerify(() => timeline.height < resizedTimelineHeight)
            openTab("translationsTab")
            tryVerify(() => timeline.visible && monitor.visible)
            compare(subtitles.parent, monitorPane)
            verify(!subtitles.visible)
            openTab("exportTab")
            tryVerify(() => !timeline.visible && findChild(editor, "export-video").visible)
            openTab("videoEditorTab")
        }

        /** Sizes a fresh timeline to the three starter tracks and retains the size while editing. */
        function test_freshProject() {
            const previousProject = suite.project
            suite.project = Object.assign({}, previousProject, { id: "fresh", revision: 0, tracks: [], clips: [] })
            const timeline = findChild(editor, "timeline")
            const scroll = findChild(timeline, "timelineScroll")
            const picture = findChild(timeline, "timelinePictureGroup")
            const audio = findChild(timeline, "timelineAudioGroup")
            tryCompare(scroll, "trackHeight", 75)
            tryCompare(picture, "height", 150)
            tryCompare(audio, "height", 75)
            compare(picture.contentHeight, picture.height)
            compare(audio.contentHeight, audio.height)
            compare(timeline.implicitHeight, timeline.height)
            const fittedHeight = timeline.height
            suite.project = Object.assign({}, suite.project, { revision: 1, tracks: [{ id: "video", kind: "video" }] })
            tryVerify(() => Boolean(findChild(timeline, "timelineLane-video")))
            compare(findChild(timeline, "timelineLane-video").height, 75)
            compare(timeline.height, fittedHeight)
            resize("editorTransitionDivider", 0, -40)
            tryVerify(() => timeline.height > fittedHeight)
            tryVerify(() => picture.lanes[0].height > 75 && audio.lanes[0].height > 75)
            compare(picture.contentHeight, picture.height)
            compare(audio.contentHeight, audio.height)
            suite.project = previousProject
        }

        /** Keeps the caption selector and both side panels visible in a narrow desktop window. */
        function test_narrowDesktopSubtitles() {
            suite.width = 460
            suite.height = 780
            openTab("subtitlesEditorTab")
            const monitor = findChild(editor, "monitor")
            const subtitles = findChild(editor, "subtitlesWorkspace")
            const timeline = findChild(editor, "timeline")
            tryVerify(() => subtitles.visible && !monitor.visible && timeline.visible)
            verify(findChild(editor, "desktopEditorLayout") && findChild(editor, "subtitlesLeftPane")?.visible)
            verify(findChild(editor, "subtitlesRightPane")?.visible)
            const timelineHeight = timeline.height
            resize("editorTimelineDivider", 0, -30)
            tryVerify(() => timeline.height > timelineHeight)
        }
    }
}
