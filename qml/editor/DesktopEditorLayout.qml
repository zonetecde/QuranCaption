pragma ComponentBehavior: Bound

import QtQuick
import QtQuick.Layouts
import QtQuick.Controls
import "../subtitles"
import "../components"

ColumnLayout {
    id: layout
    objectName: "desktopEditorLayout"
    required property var editor
    required property var timeline

    readonly property alias workflowIndex: workflowTabs.currentIndex
    readonly property alias timelinePane: dock.timelinePane
    readonly property alias transitionPane: dock.transitionPane
    readonly property Item captionFooter: null
    readonly property bool touchLayout: false
    readonly property bool inlineCaptionPreview: false
    readonly property bool wideVideo: editor.width >= 800
    readonly property bool translationsBeside: editor.translationWorkspace && editor.width >= 600

    // Keep panel geometry independent of which workspace is visible.
    readonly property bool mediaVisible: editor.videoWorkspace && (wideVideo || videoTabs.currentIndex === 0)
    readonly property bool monitorVisible: editor.translationWorkspace
        || (editor.videoWorkspace && (wideVideo || videoTabs.currentIndex === 1))
    readonly property bool inspectorVisible: editor.videoWorkspace && (wideVideo || videoTabs.currentIndex === 2)
    readonly property Item mediaPane: wideVideo ? dock.leadingPane : dock.centerPane
    readonly property alias monitorPane: dock.centerPane
    readonly property Item inspectorPane: wideVideo ? dock.detailsPane : dock.centerPane
    readonly property alias subtitlePane: dock.centerPane
    readonly property Item translationPane: editor.width >= 600 ? dock.leadingPane : dock.detailsPane
    readonly property alias exportPane: dock.centerPane

    spacing: 6

    EditorWorkspaceTabs {
        symbolFont: layout.editor.symbolFont
        id: workflowTabs
        Layout.fillWidth: true
        theme: layout.editor.theme
        compact: layout.editor.compact
    }

    EditorWorkspaceDock {
        id: dock
        Layout.fillWidth: true
        Layout.fillHeight: true
        theme: layout.editor.theme
        leadingVisible: layout.editor.subtitleWorkspace || layout.translationsBeside
            || (layout.editor.videoWorkspace && layout.wideVideo)
        detailsBelow: layout.editor.translationWorkspace && !layout.translationsBeside
        detailsVisible: layout.editor.subtitleWorkspace || detailsBelow || (layout.editor.videoWorkspace && layout.wideVideo)
        leadingPreferredWidth: layout.translationsBeside ? Math.min(450, width * 0.39) : Math.min(layout.editor.subtitleWorkspace ? 220 : 250, width * 0.24)
        timelineVisible: !layout.editor.exportWorkspace
        mediaSourcesVisible: layout.editor.videoWorkspace && layout.wideVideo
        initialTimelineHeight: layout.timeline.implicitHeight
        starterProjectId: layout.timeline.starterProjectId
    }

    EditorPanel {
        objectName: "subtitlesLeftPane"
        parent: dock.leadingPane
        anchors.fill: parent
        visible: layout.editor.subtitleWorkspace
        theme: layout.editor.theme
        ScrollView {
            id: settingsScroll
            anchors.fill: parent
            anchors.margins: 10
            contentWidth: availableWidth
            clip: true
            SubtitleReadingSettings {
                width: settingsScroll.availableWidth
                theme: layout.editor.theme
                reading: layout.editor.reading
                recitation: layout.editor.project.initialWorkflow === "recitation"
            }
        }
    }
    EditorPanel {
        objectName: "subtitlesRightPane"
        parent: dock.detailsPane
        anchors.fill: parent
        visible: layout.editor.subtitleWorkspace
        theme: layout.editor.theme
    }

    EditorWorkspaceTabs {
        symbolFont: layout.editor.symbolFont
        id: videoTabs
        visible: layout.editor.videoWorkspace && !layout.wideVideo
        Layout.fillWidth: true
        theme: layout.editor.theme
        compact: layout.editor.compact
        videoPanels: true
    }
}
