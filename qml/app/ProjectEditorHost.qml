pragma ComponentBehavior: Bound

import QtQuick
import "../editor"
import "../export"
import "../subtitles"

Item {
    id: host

    required property var store
    required property var preview
    required property var theme
    required property var timelineMedia
    required property var videoExport
    required property var subtitleFiles
    property var userSettings: null
    property var segmentation
    property var mediaSources
    signal preferencesRequested(string provider)
    signal propertiesRequested()
    required property bool projectOpen
    required property bool mobile
    required property bool shortcutsEnabled
    required property string symbolFont
    required property string quranFont

    readonly property bool subtitleInputActive: Boolean((editorLoader.item as EditorView)?.subtitleInputActive)
    readonly property real errorToastBottomOffset: exportDialog.visible ? 0
        : (editorLoader.item as EditorView)?.errorToastBottomOffset ?? 0

    signal errorRequested(string message)

    ExportDialog {
        id: exportDialog
        exporter: host.videoExport
        markedRange: (editorLoader.item as EditorView)?.exportRange ?? null
        theme: host.theme
        onErrorRequested: message => host.errorRequested(message)
    }

    SubtitleFileDialog {
        id: subtitleFileDialog
        writer: host.subtitleFiles
        project: host.store.currentProject
        onImported: cues => host.store.importSubtitles(cues)
        onErrorRequested: message => host.errorRequested(message)
    }

    Loader {
        id: editorLoader
        anchors.fill: parent
        active: host.projectOpen
        sourceComponent: EditorView {
            mobile: host.mobile
            project: host.store.editorProject ?? host.store.currentProject
            segmentationMode: host.store.segmentationMode ?? project.segmentationMode ?? "ai"
            store: host.store
            preview: host.preview
            timelineMedia: host.timelineMedia
            symbolFont: host.symbolFont
            shortcutsEnabled: host.shortcutsEnabled
                && !exportDialog.visible && !subtitleFileDialog.opened
            subtitleImportAvailable: Boolean(host.subtitleFiles && host.store.importSubtitles)
            videoExportAvailable: Boolean(host.videoExport)
            subtitleExportAvailable: subtitleFileDialog.available
            chapterExportAvailable: subtitleFileDialog.chaptersAvailable
            quranFont: host.quranFont
            onSrtImportRequested: subtitleFileDialog.openImport()
            userSettings: host.userSettings
            segmentation: host.segmentation
            mediaSources: host.mediaSources
            onPreferencesRequested: provider => host.preferencesRequested(provider)
            onPropertiesRequested: host.propertiesRequested()
            onErrorRequested: message => host.errorRequested(message)
            onExportRequested: format => {
                if (format === "video")
                    exportDialog.open()
                else
                    subtitleFileDialog.openExport(format)
            }
            theme: host.theme
        }
    }
}
