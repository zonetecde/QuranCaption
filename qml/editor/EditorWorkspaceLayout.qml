pragma ComponentBehavior: Bound

import QtQuick
import "../timeline"

Item {
    id: workspace

    required property var editor
    required property var shortcuts

    readonly property int workflowIndex: layoutLoader.item?.workflowIndex ?? 0
    readonly property alias timeline: timeline
    readonly property alias mediaBin: panels.mediaBin
    readonly property alias programMonitor: panels.programMonitor
    readonly property alias subtitleEditor: panels.subtitleEditor
    readonly property alias reviewing: panels.reviewing
    readonly property alias translationEditor: panels.translationEditor

    anchors.fill: parent
    anchors.margins: workspace.editor.compact ? 6 : 10

    Loader {
        id: layoutLoader
        anchors.fill: parent
        sourceComponent: workspace.editor.mobile ? mobileLayout : desktopLayout
    }

    Component {
        id: desktopLayout
        DesktopEditorLayout {
            editor: workspace.editor
            timeline: workspace.timeline
        }
    }

    Component {
        id: mobileLayout
        MobileEditorLayout {
            reviewCount: panels.reviewCount
            editor: workspace.editor
            timeline: workspace.timeline
            subtitleEditor: workspace.subtitleEditor
        }
    }

    EditorWorkspacePanels {
        id: panels
        insertShortcutText: workspace.shortcuts.insert.nativeText
        editor: workspace.editor
        timeline: workspace.timeline
        presentation: layoutLoader.item
    }

    TimelineView {
        id: timeline
        parent: layoutLoader.item?.timelinePane ?? workspace
        anchors.fill: parent
        nextSubtitleStartUs: workspace.editor.subtitleWorkspace && panels.subtitleEditor.manual ? panels.subtitleEditor.nextStartUs : -1
        subtitleDraft: workspace.editor.subtitleWorkspace && panels.subtitleEditor.manual && !panels.subtitleEditor.editing
            ? panels.subtitleEditor.draft : null
        linkSequence: workspace.shortcuts.link.sequence
        splitSequence: workspace.shortcuts.split.sequence
        splitShortcutText: workspace.shortcuts.split.nativeText
        duplicateSequence: workspace.shortcuts.duplicate.sequence
        duplicateShortcutText: workspace.shortcuts.duplicate.nativeText
        deleteSequence: workspace.shortcuts.deleteClip.sequence
        backspaceSequence: workspace.shortcuts.backspace.sequence
        linkShortcutText: workspace.shortcuts.link.nativeText
        deleteShortcutText: workspace.shortcuts.deleteClip.nativeText + " / " + workspace.shortcuts.backspace.nativeText
        timelineMedia: workspace.editor.timelineMedia
        timeline.quranFont: workspace.editor.quranFont
        symbolFont: workspace.editor.symbolFont
        navigationShortcutsEnabled: workspace.editor.shortcutsAvailable
        clipboardShortcutsEnabled: workspace.editor.shortcutsAvailable
            && !(workspace.Window.activeFocusItem instanceof TextInput)
            && !(workspace.Window.activeFocusItem instanceof TextEdit)
        visible: Boolean(layoutLoader.item) && !workspace.editor.exportWorkspace
        theme: workspace.editor.theme
        store: workspace.editor.store
        preview: workspace.editor.preview
        project: workspace.editor.project
        canvas: workspace.editor.canvas
        assets: workspace.editor.assets
        compact: workspace.editor.compact
        phonePortrait: layoutLoader.item?.touchLayout ?? false
        phoneCaptions: Boolean(layoutLoader.item?.captionFooter)
    }
}
