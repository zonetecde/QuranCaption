pragma ComponentBehavior: Bound

import QtQuick
import QtQuick.Layouts
import "../export"
import "../subtitles"

GridLayout {
    id: panels

    required property var editor
    required property int workspaceIndex
    required property var timeline

    readonly property alias mediaBin: mediaBin
    readonly property alias programMonitor: programMonitor
    readonly property alias subtitleEditor: subtitleEditor
    readonly property alias translationEditor: translationEditor

        Layout.fillWidth: true
        Layout.fillHeight: true
        columns: panels.editor.videoWorkspace && !panels.editor.compact ? 3
            : panels.editor.sideBySide || panels.editor.subtitleMonitorBeside ? 2 : 1
        uniformCellWidths: panels.editor.sideBySide
        columnSpacing: 6
        rowSpacing: 6

        MediaBin {
            id: mediaBin
            visible: panels.editor.videoWorkspace && (!panels.editor.compact || panels.workspaceIndex === 0)
            Layout.row: 0
            Layout.column: 0
            Layout.fillWidth: panels.editor.compact
            Layout.fillHeight: true
            Layout.preferredWidth: Math.min(232, panels.editor.width * 0.22)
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
            symbolFont: panels.editor.symbolFont
            onErrorRequested: message => panels.editor.errorRequested(message)
            visible: panels.editor.subtitleWorkspace || (panels.editor.videoWorkspace
                && (!panels.editor.compact || panels.workspaceIndex === 1))
            smallPreview: panels.editor.subtitleWorkspace
            Layout.row: 0
            Layout.column: panels.editor.subtitleMonitorBeside || (panels.editor.videoWorkspace && !panels.editor.compact) ? 1 : 0
            Layout.fillWidth: !panels.editor.subtitleMonitorBeside
            Layout.fillHeight: !panels.editor.subtitleWorkspace
            Layout.alignment: Qt.AlignTop
            Layout.preferredWidth: panels.editor.subtitleMonitorBeside ? Math.min(336, panels.editor.width * 0.30) : -1
            Layout.preferredHeight: panels.editor.subtitleWorkspace
                ? Math.min(panels.editor.subtitleMonitorBeside ? 245 : 118, panels.editor.height * 0.27) : -1
            theme: panels.editor.theme
            preview: panels.editor.preview
            compact: panels.editor.compact
            clipCount: (panels.editor.project.clips || []).length
            canvasRatio: panels.editor.canvasRatio
            canvasResolution: Qt.size(panels.editor.canvas.width || 1280, panels.editor.canvas.height || 720)
            canvasBackground: panels.editor.canvas.background || panels.editor.theme.monitorCanvas
            canvasSize: panels.editor.canvasSize
        }

        ProjectInspector {
            id: inspector
            visible: panels.editor.videoWorkspace && (!panels.editor.compact || panels.workspaceIndex === 2)
            Layout.row: 0
            Layout.column: panels.editor.compact ? 0 : 2
            Layout.fillWidth: panels.editor.compact
            Layout.fillHeight: true
            Layout.preferredWidth: Math.min(274, panels.editor.width * 0.27)
            theme: panels.editor.theme
            project: panels.editor.project
            canvas: panels.editor.canvas
            canvasSize: panels.editor.canvasSize
            store: panels.editor.store
        }

        SubtitleWorkspace {
            id: subtitleEditor
            visible: panels.editor.subtitleWorkspace
            Layout.row: panels.editor.subtitleMonitorBeside ? 0 : 1
            Layout.column: 0
            Layout.fillWidth: true
            Layout.fillHeight: true
            theme: panels.editor.theme
            store: panels.editor.store
            project: panels.editor.project
            positionUs: panels.editor.preview.positionUs
            subtitle: panels.timeline.selectedSubtitle
            selectionEditable: panels.timeline.selectionEditable
            shortcutsEnabled: panels.editor.shortcutsAvailable
            importAvailable: panels.editor.subtitleImportAvailable
            quranFont: panels.editor.quranFont
            onSaved: clipId => panels.timeline.selectSubtitle(clipId)
            onImportRequested: panels.editor.srtImportRequested()
        }

        TranslationWorkspace {
            id: translationEditor
            visible: panels.editor.translationWorkspace
            Layout.row: 0
            Layout.column: 0
            Layout.fillWidth: true
            Layout.fillHeight: true
            theme: panels.editor.theme
            store: panels.editor.store
            subtitle: panels.timeline.selectedSubtitle
            selectionEditable: panels.timeline.selectionEditable
        }

        ExportWorkspace {
            visible: panels.editor.exportWorkspace
            Layout.row: 0
            Layout.column: 0
            Layout.fillWidth: true
            Layout.fillHeight: true
            theme: panels.editor.theme
            videoAvailable: panels.editor.videoExportAvailable
            subtitleAvailable: panels.editor.subtitleExportAvailable
            chaptersAvailable: panels.editor.chapterExportAvailable
            onRequested: format => panels.editor.exportRequested(format)
        }
}
