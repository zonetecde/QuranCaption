pragma ComponentBehavior: Bound

import QtQuick
import QtQuick.Layouts
import "../components"
import "../export"
import "../subtitles"

Item {
    id: panels

    required property var editor
    required property int workspaceIndex
    required property var timeline
    property Item captionFooter

    readonly property alias mediaBin: mediaBin
    readonly property alias programMonitor: programMonitor
    readonly property alias subtitleEditor: subtitleEditor
    readonly property alias translationEditor: translationEditor
    readonly property alias timelinePane: dock.timelinePane
    readonly property bool wideVideo: editor.width >= 800
    readonly property bool captionWorkspace: editor.subtitleWorkspace || editor.translationWorkspace
    readonly property bool captionsBeside: captionWorkspace && editor.width >= 600

    Layout.fillWidth: true
    Layout.fillHeight: true

    EditorWorkspaceDock {
        id: dock
        anchors.fill: parent
        theme: panels.editor.theme
        leadingVisible: (panels.wideVideo && !panels.editor.exportWorkspace) || panels.captionsBeside
        leadingPreferredWidth: panels.captionsBeside ? Math.min(450, width * 0.39) : Math.min(250, width * 0.24)
        detailsBelow: panels.captionWorkspace && !panels.captionsBeside && !programMonitor.phoneCaptions
        detailsVisible: (panels.editor.videoWorkspace && panels.wideVideo) || detailsBelow
        timelineVisible: !panels.editor.exportWorkspace
        initialTimelineHeight: panels.captionFooter ? 190 : panels.timeline.implicitHeight
        starterProjectId: panels.timeline.starterProjectId
    }

    EditorPanel {
        objectName: "editorTransitionPane"
        parent: dock.transitionPane
        anchors.fill: parent
        theme: panels.editor.theme
    }

    MediaBin {
        id: mediaBin
        parent: panels.wideVideo ? dock.leadingPane : dock.centerPane
        anchors.fill: parent
        visible: panels.editor.videoWorkspace && (panels.wideVideo || panels.workspaceIndex === 0)
        theme: panels.editor.theme
        store: panels.editor.store
        preview: panels.editor.preview
        assets: panels.editor.assets
        compact: panels.editor.compact
        onAssetDragged: (asset, scenePosition) => {
            panels.editor.draggedAsset = asset
            panels.editor.dragPosition = panels.editor.mapFromItem(null, scenePosition.x, scenePosition.y)
            panels.timeline.previewAssetDrop(asset, scenePosition)
        }
        onAssetDropped: (assetId, scenePosition) => {
            panels.editor.draggedAsset = null
            panels.timeline.dropAsset(assetId, scenePosition)
        }
        onAssetDragCanceled: {
            panels.editor.draggedAsset = null
            panels.timeline.cancelAssetDrop()
        }
    }

    ProgramMonitor {
        id: programMonitor
        parent: dock.centerPane
        width: parent.width
        height: phoneCaptions ? transportHeight + 2 : parent.height
        y: parent.height - height
        visible: !panels.editor.exportWorkspace && (!panels.editor.videoWorkspace || panels.wideVideo || panels.workspaceIndex === 1)
        symbolFont: panels.editor.symbolFont
        smallPreview: panels.captionWorkspace
        phoneCaptions: Boolean(panels.captionFooter) && subtitleEditor.recitation
        previewSlot: phoneCaptions ? subtitleEditor.previewSlot : null
        theme: panels.editor.theme
        preview: panels.editor.preview
        compact: panels.editor.compact
        clipCount: (panels.editor.project.clips || []).length
        canvasRatio: panels.editor.canvasRatio
        canvasResolution: Qt.size(panels.editor.canvas.width || 1280, panels.editor.canvas.height || 720)
        canvasBackground: panels.editor.canvas.background || panels.editor.theme.monitorCanvas
        canvasSize: panels.editor.canvasSize
        onErrorRequested: message => panels.editor.errorRequested(message)
    }

    ProjectInspector {
        id: inspector
        parent: panels.wideVideo ? dock.detailsPane : dock.centerPane
        anchors.fill: parent
        visible: panels.editor.videoWorkspace && (panels.wideVideo || panels.workspaceIndex === 2)
        theme: panels.editor.theme
        project: panels.editor.project
        canvas: panels.editor.canvas
        canvasSize: panels.editor.canvasSize
        store: panels.editor.store
    }

    SubtitleWorkspace {
        id: subtitleEditor
        parent: programMonitor.phoneCaptions ? dock.centerPane : panels.captionsBeside ? dock.leadingPane : dock.detailsPane
        width: parent.width
        height: programMonitor.phoneCaptions ? programMonitor.y : parent.height
        visible: panels.editor.subtitleWorkspace
        theme: panels.editor.theme
        store: panels.editor.store
        project: panels.editor.project
        positionUs: panels.editor.preview.positionUs
        subtitle: panels.timeline.selectedSubtitle
        selectionEditable: panels.timeline.selectionEditable
        shortcutsEnabled: panels.editor.shortcutsAvailable
        importAvailable: panels.editor.subtitleImportAvailable
        quranFont: panels.editor.quranFont
        footer: panels.captionFooter
        onSaved: clipId => panels.timeline.selectSubtitle(clipId)
        onImportRequested: panels.editor.srtImportRequested()
    }

    TranslationWorkspace {
        id: translationEditor
        parent: panels.captionsBeside ? dock.leadingPane : dock.detailsPane
        anchors.fill: parent
        visible: panels.editor.translationWorkspace
        theme: panels.editor.theme
        store: panels.editor.store
        subtitle: panels.timeline.selectedSubtitle
        selectionEditable: panels.timeline.selectionEditable
    }

    ExportWorkspace {
        parent: dock.centerPane
        anchors.fill: parent
        visible: panels.editor.exportWorkspace
        theme: panels.editor.theme
        videoAvailable: panels.editor.videoExportAvailable
        subtitleAvailable: panels.editor.subtitleExportAvailable
        chaptersAvailable: panels.editor.chapterExportAvailable
        onRequested: format => panels.editor.exportRequested(format)
    }
}
