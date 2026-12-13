pragma ComponentBehavior: Bound

import QtQuick
import "../components"
import "../export"
import "../subtitles"
import "../media"

Item {
    id: panels
    required property var editor
    required property var timeline
    required property string insertShortcutText
    required property var presentation

    readonly property alias mediaBin: mediaBin
    readonly property alias programMonitor: programMonitor
    readonly property alias subtitleEditor: subtitleEditor
    readonly property alias translationEditor: translationEditor
    readonly property Item captionFooter: presentation?.captionFooter ?? null
    readonly property int reviewCount: review.clips.length
    readonly property bool reviewing: review.activeFocus || Boolean(presentation?.reviewPopup?.opened)
    MediaDragController {
        id: dragController
        editor: panels.editor
        timeline: panels.timeline
    }

    EditorPanel {
        id: transitionPane
        objectName: "editorTransitionPane"
        parent: panels.presentation?.transitionPane ?? panels
        anchors.fill: parent
        visible: parent !== panels
        theme: panels.editor.theme
    }

    SubtitleReviewPanel {
        id: review
        parent: panels.presentation?.reviewPopup?.contentItem ?? transitionPane
        anchors.fill: parent
        visible: panels.editor.subtitleWorkspace && clips.length > 0
            && (panels.presentation?.reviewPopup?.opened ?? true)
        editor: panels.editor
        timeline: panels.timeline
        subtitleEditor: subtitleEditor
        onChosen: panels.presentation?.reviewPopup?.close()
    }

    MediaBin {
        id: mediaBin
        parent: panels.presentation?.mediaPane ?? panels
        anchors.fill: parent
        visible: panels.presentation?.mediaVisible === true
        theme: panels.editor.theme
        store: panels.editor.store
        preview: panels.editor.preview
        media: panels.editor.timelineMedia
        transfer: panels.editor.mediaSources?.transfer ?? null
        clips: panels.editor.project.clips ?? []
        timeLabel: panels.timeline.timeLabel
        insertShortcutText: panels.insertShortcutText
        symbolFont: panels.editor.symbolFont
        assets: panels.editor.assets
        compact: panels.editor.compact
        onAssetDragged: (asset, point) => dragController.update(asset, point)
        onAssetDropped: (assetId, point) => dragController.drop(assetId, point)
        onAssetDragCanceled: dragController.cancel()
    }

    ProgramMonitor {
        id: programMonitor
        parent: panels.presentation?.monitorPane ?? panels
        width: parent.width
        height: phoneCaptions ? transportHeight + 2 : parent.height
        y: parent.height - height
        visible: panels.presentation?.monitorVisible === true && (!phoneCaptions || panels.editor.manualSegmentation)
        symbolFont: panels.editor.symbolFont
        smallPreview: panels.editor.subtitleWorkspace || panels.editor.translationWorkspace
        phoneCaptions: panels.presentation?.inlineCaptionPreview ?? false
        timeLabel: panels.timeline.timeLabel
        previewSlot: phoneCaptions ? subtitleEditor.previewSlot : null
        theme: panels.editor.theme
        preview: panels.editor.preview
        compact: panels.editor.compact
        clipCount: (panels.editor.project.clips || []).length
        canvasRatio: panels.editor.canvasRatio
        canvasResolution: Qt.size(panels.editor.canvas.width || 1280, panels.editor.canvas.height || 720)
        canvasBackground: panels.editor.canvas.background || panels.editor.theme.monitorCanvas
        canvasSize: panels.editor.canvasSize
        onPropertiesRequested: panels.editor.propertiesRequested()
        onErrorRequested: message => panels.editor.errorRequested(message)
    }

    MediaSourceWorkspace {
        mediaDrag: dragController
        parent: panels.presentation?.inspectorPane ?? panels
        anchors.fill: parent
        visible: panels.presentation?.inspectorVisible === true
        editor: panels.editor
        shortcutsPane: panels.presentation?.wideVideo && panels.editor.videoWorkspace ? transitionPane : null
    }

    SubtitleEditorPanel {
        id: subtitleEditor
        editor: panels.editor
        parent: panels.presentation?.subtitlePane ?? panels
        width: parent.width
        height: programMonitor.phoneCaptions && manual ? programMonitor.y : parent.height
        visible: panels.editor.subtitleWorkspace
        subtitle: panels.timeline.selectedSubtitle
        selectedTrackId: panels.timeline.selectedTrackId
        placementAvailable: Boolean(panels.timeline.subtitleDraftTrackId)
        selectionEditable: panels.timeline.selectionEditable
        shortcutsEnabled: panels.editor.shortcutsAvailable
        importAvailable: panels.editor.subtitleImportAvailable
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
        visible: panels.editor.translationWorkspace
        quranFont: panels.editor.quranFont
        theme: panels.editor.theme
        store: panels.editor.store
        subtitle: panels.timeline.selectedSubtitle
        selectionEditable: panels.timeline.selectionEditable
    }

    ExportWorkspace {
        parent: panels.presentation?.exportPane ?? panels
        anchors.fill: parent
        visible: panels.editor.exportWorkspace
        symbolFont: panels.editor.symbolFont
        theme: panels.editor.theme
        videoAvailable: panels.editor.videoExportAvailable
        subtitleAvailable: panels.editor.subtitleExportAvailable
        chaptersAvailable: panels.editor.chapterExportAvailable
        onRequested: format => panels.editor.exportRequested(format)
    }
}
