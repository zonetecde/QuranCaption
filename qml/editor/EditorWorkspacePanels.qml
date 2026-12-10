pragma ComponentBehavior: Bound

import QtQuick
import "../components"
import "../export"
import "../subtitles"

Item {
    id: panels

    required property var editor
    required property var timeline
    required property var presentation

    readonly property alias mediaBin: mediaBin
    readonly property alias programMonitor: programMonitor
    readonly property alias subtitleEditor: subtitleEditor
    readonly property alias translationEditor: translationEditor
    readonly property Item captionFooter: presentation?.captionFooter ?? null

    EditorPanel {
        objectName: "editorTransitionPane"
        parent: panels.presentation?.transitionPane ?? panels
        anchors.fill: parent
        visible: parent !== panels
        theme: panels.editor.theme
    }

    MediaBin {
        id: mediaBin
        parent: panels.presentation?.mediaPane ?? panels
        anchors.fill: parent
        visible: parent !== panels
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
        parent: panels.presentation?.monitorPane ?? panels
        width: parent.width
        height: phoneCaptions ? transportHeight + 2 : parent.height
        y: parent.height - height
        visible: parent !== panels
        symbolFont: panels.editor.symbolFont
        smallPreview: panels.editor.subtitleWorkspace || panels.editor.translationWorkspace
        phoneCaptions: panels.presentation?.inlineCaptionPreview ?? false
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
        parent: panels.presentation?.inspectorPane ?? panels
        anchors.fill: parent
        visible: parent !== panels
        theme: panels.editor.theme
        project: panels.editor.project
        canvas: panels.editor.canvas
        canvasSize: panels.editor.canvasSize
        store: panels.editor.store
    }

    SubtitleWorkspace {
        id: subtitleEditor
        showTranslation: panels.editor.reading.showTranslation
        showTransliteration: panels.editor.reading.showTransliteration
        parent: panels.presentation?.subtitlePane ?? panels
        width: parent.width
        height: programMonitor.phoneCaptions ? programMonitor.y : parent.height
        visible: parent !== panels
        theme: panels.editor.theme
        store: panels.editor.store
        project: panels.editor.project
        positionUs: panels.editor.preview.positionUs
        subtitle: panels.timeline.selectedSubtitle
        selectedTrackId: panels.timeline.selectedTrackId
        selectionEditable: panels.timeline.selectionEditable
        shortcutsEnabled: panels.editor.shortcutsAvailable
        importAvailable: panels.editor.subtitleImportAvailable
        quranFont: panels.editor.quranFont
        footer: panels.captionFooter
        onSaved: clipId => {
            if (!selectedTrackId)
                panels.timeline.selectSubtitle(clipId)
        }
        onImportRequested: panels.editor.srtImportRequested()
    }

    TranslationWorkspace {
        id: translationEditor
        parent: panels.presentation?.translationPane ?? panels
        anchors.fill: parent
        visible: parent !== panels
        theme: panels.editor.theme
        store: panels.editor.store
        subtitle: panels.timeline.selectedSubtitle
        selectionEditable: panels.timeline.selectionEditable
    }

    ExportWorkspace {
        parent: panels.presentation?.exportPane ?? panels
        anchors.fill: parent
        visible: parent !== panels
        theme: panels.editor.theme
        videoAvailable: panels.editor.videoExportAvailable
        subtitleAvailable: panels.editor.subtitleExportAvailable
        chaptersAvailable: panels.editor.chapterExportAvailable
        onRequested: format => panels.editor.exportRequested(format)
    }
}
