pragma ComponentBehavior: Bound

import QtQuick
import QtQuick.Layouts
import QtQuick.Controls
import "../components"
import "../subtitles"

ColumnLayout {
    id: layout
    objectName: "mobileEditorLayout"
    required property var editor
    required property var timeline
    required property SubtitleWorkspace subtitleEditor
    required property int reviewCount
    readonly property var reviewPopup: captionsBeside ? null : reviewButton.popup

    readonly property alias workflowIndex: workflowTabs.currentIndex
    readonly property alias timelinePane: dock.timelinePane
    readonly property alias transitionPane: dock.transitionPane
    readonly property bool touchLayout: editor.width < 600 && editor.height > editor.width
    readonly property bool wideVideo: editor.width >= 800
    readonly property bool captionWorkspace: editor.subtitleWorkspace || editor.translationWorkspace
    readonly property bool captionsBeside: captionWorkspace && editor.width >= 600
    readonly property Item captionFooter: touchLayout && editor.subtitleWorkspace ? footer : null
    readonly property bool inlineCaptionPreview: Boolean(captionFooter) && subtitleEditor.recitation

    readonly property bool mediaVisible: editor.videoWorkspace && (wideVideo || videoTabs.currentIndex === 0)
    readonly property bool monitorVisible: captionWorkspace
        || (editor.videoWorkspace && (wideVideo || videoTabs.currentIndex === 1))
    readonly property bool inspectorVisible: editor.videoWorkspace && (wideVideo || videoTabs.currentIndex === 2)
    readonly property Item mediaPane: wideVideo ? dock.leadingPane : dock.centerPane
    readonly property alias monitorPane: dock.centerPane
    readonly property Item inspectorPane: wideVideo ? dock.detailsPane : dock.centerPane
    readonly property Item subtitlePane: editor.width >= 600 ? dock.leadingPane
        : touchLayout && subtitleEditor.recitation ? dock.centerPane : dock.detailsPane
    readonly property Item translationPane: editor.width >= 600 ? dock.leadingPane : dock.detailsPane
    readonly property alias exportPane: dock.centerPane

    spacing: touchLayout ? 3 : 6

    Item {
        id: topTabs
        visible: !layout.touchLayout
        Layout.fillWidth: true
        Layout.preferredHeight: workflowTabs.implicitHeight
    }

    RowLayout {
        id: captionTools
        Layout.fillWidth: true
        visible: layout.editor.subtitleWorkspace
        SubtitleReviewButton {
            id: reviewButton
            visible: !layout.captionsBeside && count > 0
            count: layout.reviewCount
            symbolFont: layout.editor.symbolFont
        }
        AppButton {
            objectName: "subtitleReadingSettingsButton"
            text: qsTrId("editor.reading.settings")
            onClicked: settingsPopup.open()
            Popup {
                id: settingsPopup
                objectName: "subtitleReadingSettingsPopup"
                y: parent.height
                width: Math.min(290, layout.width)
                margins: 6
                padding: 12
                background: Rectangle {
                    radius: 8
                    color: layout.editor.theme.panel
                    border.color: layout.editor.theme.line
                }
                focus: true
                contentItem: SubtitleReadingSettings {
                    theme: layout.editor.theme
                    reading: layout.editor.reading
                    recitation: layout.subtitleEditor.recitation
                }
            }
        }
    }

    EditorWorkspaceTabs {
        symbolFont: layout.editor.symbolFont
        id: workflowTabs
        parent: layout.touchLayout ? bottomTabs : topTabs
        anchors.fill: parent
        theme: layout.editor.theme
        compact: layout.editor.compact
        touchLayout: layout.touchLayout
        initialIndex: touchLayout ? 1 : 0
    }

    EditorWorkspaceDock {
        id: dock
        Layout.fillWidth: true
        Layout.fillHeight: true
        theme: layout.editor.theme
        leadingVisible: (layout.wideVideo && !layout.editor.exportWorkspace) || layout.captionsBeside
        detailsBelow: layout.captionWorkspace && !layout.captionsBeside && !layout.inlineCaptionPreview
        detailsVisible: detailsBelow || (layout.editor.videoWorkspace && layout.wideVideo)
        leadingPreferredWidth: layout.captionsBeside ? Math.min(450, width * 0.39) : Math.min(250, width * 0.24)
        timelineVisible: !layout.editor.exportWorkspace
            && (Boolean(layout.editor.draggedAsset) || !(layout.editor.videoWorkspace && !layout.wideVideo && videoTabs.currentIndex === 2))
        mediaSourcesVisible: layout.editor.videoWorkspace && layout.wideVideo
        initialTimelineHeight: layout.captionFooter ? 190 : layout.timeline.implicitHeight
        starterProjectId: layout.timeline.starterProjectId
    }

    Item {
        id: footer
        visible: Boolean(layout.captionFooter)
        Layout.fillWidth: true
        Layout.preferredHeight: layout.subtitleEditor.footerHeight
    }

    EditorWorkspaceTabs {
        symbolFont: layout.editor.symbolFont
        id: videoTabs
        visible: layout.editor.videoWorkspace && !layout.wideVideo
        Layout.fillWidth: true
        theme: layout.editor.theme
        compact: layout.editor.compact
        touchLayout: layout.touchLayout
        videoPanels: true
    }

    Item {
        id: bottomTabs
        visible: layout.touchLayout
        Layout.fillWidth: true
        Layout.preferredHeight: workflowTabs.implicitHeight
    }
}
