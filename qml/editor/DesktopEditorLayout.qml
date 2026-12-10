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

    readonly property Item mediaPane: editor.videoWorkspace && (wideVideo || videoTabs.currentIndex === 0)
        ? (wideVideo ? dock.leadingPane : dock.centerPane) : null
    readonly property Item monitorPane: editor.translationWorkspace
        || (editor.videoWorkspace && (wideVideo || videoTabs.currentIndex === 1)) ? dock.centerPane : null
    readonly property Item inspectorPane: editor.videoWorkspace && (wideVideo || videoTabs.currentIndex === 2)
        ? (wideVideo ? dock.detailsPane : dock.centerPane) : null
    readonly property Item subtitlePane: editor.subtitleWorkspace ? dock.centerPane : null
    readonly property Item translationPane: editor.translationWorkspace
        ? (translationsBeside ? dock.leadingPane : dock.detailsPane) : null
    readonly property Item exportPane: editor.exportWorkspace ? dock.centerPane : null

    spacing: 6

    EditorWorkspaceTabs {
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
        leadingPreferredWidth: layout.translationsBeside ? Math.min(450, width * 0.39) : Math.min(250, width * 0.24)
        timelineVisible: !layout.editor.exportWorkspace
        initialTimelineHeight: layout.timeline.implicitHeight
        starterProjectId: layout.timeline.starterProjectId
    }

    EditorPanel {
        objectName: "subtitlesLeftPane"
        parent: dock.leadingPane
        anchors.fill: parent
        visible: layout.editor.subtitleWorkspace
        theme: layout.editor.theme
        ColumnLayout {
            anchors.fill: parent
            anchors.margins: 10
            spacing: 10
            ScrollView {
                id: settingsScroll
                Layout.fillWidth: true
                Layout.fillHeight: true
                contentWidth: availableWidth
                clip: true
                SubtitleReadingSettings {
                    id: settings
                    width: settingsScroll.availableWidth
                    theme: layout.editor.theme
                    reading: layout.editor.reading
                    recitation: layout.editor.project.initialWorkflow === "recitation"
                }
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
        id: videoTabs
        visible: layout.editor.videoWorkspace && !layout.wideVideo
        Layout.fillWidth: true
        theme: layout.editor.theme
        compact: layout.editor.compact
        videoPanels: true
    }
}
