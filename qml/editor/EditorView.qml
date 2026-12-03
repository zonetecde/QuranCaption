pragma ComponentBehavior: Bound

import QtQuick
import QtQuick.Controls
import QtQuick.Layouts
import "../components"
import "../export"
import "../subtitles"
import "../timeline"

Item {
    id: editor

    required property var project
    required property var store
    required property var preview
    required property var theme
    property var timelineMedia: null
    property string symbolFont
    property string quranFont
    property bool videoExportAvailable: false
    property bool subtitleExportAvailable: false
    property bool chapterExportAvailable: false

    readonly property bool videoWorkspace: workflowTabs.currentIndex === 0
    readonly property bool subtitleWorkspace: workflowTabs.currentIndex === 1
    readonly property bool translationWorkspace: workflowTabs.currentIndex === 2
    readonly property bool exportWorkspace: workflowTabs.currentIndex === 3
    readonly property bool subtitleMonitorBeside: subtitleWorkspace && (width >= 600 || height < 460)

    readonly property bool compact: width < 800 || height < 420
    readonly property bool sideBySide: videoWorkspace && compact && width >= 600 && width > height * 1.35
    readonly property var canvas: project && project.canvas ? project.canvas : ({})
    readonly property real canvasRatio: canvas.width && canvas.height ? canvas.width / canvas.height : 16 / 9
    readonly property string canvasSize: canvas.width && canvas.height
        ? qsTrId("editor.canvas.dimensions").arg(canvas.width).arg(canvas.height) : "—"
    readonly property var assets: Array.from(project.assets || [])
    readonly property var exportRange: timeline.exportRange
    readonly property bool subtitleInputActive: subtitleEditor.inputActive || translationEditor.inputActive
    readonly property bool seekShortcutsAvailable: shortcutsAvailable && programMonitor.canSeek
    readonly property bool shortcutsAvailable: shortcutsEnabled && !exportWorkspace && !mediaBin.choosingFile
        && !timeline.contextMenuOpen && !subtitleInputActive && !canvasOffer.visible && !programMonitor.exportingFrame
    property bool shortcutsEnabled: true
    property bool subtitleImportAvailable: false
    property var draggedAsset: null
    property point dragPosition
    property string toastedPlacementError

    signal srtImportRequested()
    signal exportRequested(string format)

    Connections {
        target: editor.store
        /** Lets subsequent model errors show in the editor banner. */
        function onErrorMessageChanged() {
            editor.toastedPlacementError = ""
        }
    }

    Toast {
        id: placementToast
        objectName: "subtitlePlacementToast"
        theme: editor.theme
        symbolFont: editor.symbolFont
        icon: "error"
        accentColor: editor.theme.error
        bottomOffset: editor.subtitleWorkspace ? timeline.height + 10 : 0
    }

    Shortcut {
        sequence: "Space"
        enabled: editor.shortcutsAvailable
        autoRepeat: false
        onActivated: editor.preview.togglePlayback()
    }

    Shortcut {
        sequence: "Left"
        enabled: editor.seekShortcutsAvailable
        onActivated: programMonitor.seekRelative(-1)
    }

    Shortcut {
        sequence: "Right"
        enabled: editor.seekShortcutsAvailable
        onActivated: programMonitor.seekRelative(1)
    }

    Shortcut {
        sequence: "S"
        enabled: editor.shortcutsAvailable && !(editor.subtitleWorkspace && subtitleEditor.recitation)
        autoRepeat: false
        onActivated: timeline.snapEnabled = !timeline.snapEnabled
    }

    Shortcut {
        sequences: ["Return", "Enter"]
        enabled: editor.videoWorkspace && editor.shortcutsAvailable && Boolean(mediaBin.selectedAsset)
        autoRepeat: false
        onActivated: mediaBin.insertAtPlayhead()
    }

    Shortcut {
        id: splitShortcut
        sequence: "Ctrl+K"
        enabled: editor.shortcutsAvailable && timeline.selectionEditable && typeof editor.store.splitClips === "function"
        autoRepeat: false
        onActivated: timeline.splitSelectedClips()
    }

    Shortcut {
        id: duplicateShortcut
        sequence: "Ctrl+D"
        enabled: editor.shortcutsAvailable && timeline.selectionEditable && typeof editor.store.duplicateClips === "function"
        autoRepeat: false
        onActivated: timeline.duplicateSelectedClips()
    }

    Shortcut {
        id: deleteShortcut
        sequence: "Delete"
        enabled: editor.shortcutsAvailable && timeline.selectionEditable
        autoRepeat: false
        onActivated: timeline.deleteSelectedClip()
    }

    Shortcut {
        id: backspaceShortcut
        sequence: "Backspace"
        enabled: deleteShortcut.enabled
        autoRepeat: false
        onActivated: timeline.deleteSelectedClip()
    }

    Shortcut {
        id: linkShortcut
        sequence: "U"
        enabled: editor.shortcutsAvailable && Boolean(timeline.clipLinkAction)
        autoRepeat: false
        onActivated: timeline.toggleClipLink()
    }

    component WorkspaceTab: TabButton {
        id: tab
        implicitHeight: editor.compact ? 42 : 38
        contentItem: Label {
            text: tab.text
            color: tab.checked ? editor.theme.accent : editor.theme.muted
            horizontalAlignment: Text.AlignHCenter
            verticalAlignment: Text.AlignVCenter
            font.pixelSize: editor.compact ? 11 : 13
            wrapMode: Text.WordWrap
            elide: Text.ElideRight
        }
        background: Rectangle {
            color: tab.checked || tab.hovered ? editor.theme.elevated : editor.theme.surface
            border.color: tab.visualFocus ? editor.theme.accent : editor.theme.line
        }
    }

    ColumnLayout {
        anchors.fill: parent
        anchors.margins: editor.compact ? 6 : 10
        spacing: 6

        Label {
            Layout.fillWidth: true
            text: editor.project ? editor.project.title : ""
            color: editor.theme.text
            font.pixelSize: editor.compact ? 17 : 20
            font.weight: Font.DemiBold
            elide: Text.ElideRight
        }

        Label {
            objectName: "editorError"
            Layout.fillWidth: true
            visible: text.length > 0
            text: (editor.store.errorMessage === editor.toastedPlacementError
                ? "" : editor.store.errorMessage) || editor.preview.errorMessage
            color: editor.theme.error
            wrapMode: Text.Wrap
        }

        TabBar {
            id: workflowTabs
            objectName: "editorWorkflowTabs"
            Layout.fillWidth: true
            spacing: 2
            background: Rectangle { color: editor.theme.bg }

            WorkspaceTab { objectName: "videoEditorTab"; text: qsTrId("editor.workspace.videoEditor") }
            WorkspaceTab { objectName: "subtitlesEditorTab"; text: qsTrId("editor.workspace.subtitlesEditor") }
            WorkspaceTab { objectName: "translationsTab"; text: qsTrId("editor.workspace.translations") }
            WorkspaceTab { objectName: "exportTab"; text: qsTrId("editor.workspace.export") }
        }

        GridLayout {
            Layout.fillWidth: true
            Layout.fillHeight: true
            columns: editor.videoWorkspace && !editor.compact ? 3
                : editor.sideBySide || editor.subtitleMonitorBeside ? 2 : 1
            uniformCellWidths: editor.sideBySide
            columnSpacing: 6
            rowSpacing: 6

            MediaBin {
                id: mediaBin
                visible: editor.videoWorkspace && (!editor.compact || workspaceTabs.currentIndex === 0)
                Layout.row: 0
                Layout.column: 0
                Layout.fillWidth: editor.compact
                Layout.fillHeight: true
                Layout.preferredWidth: Math.min(232, editor.width * 0.22)
                theme: editor.theme
                store: editor.store
                preview: editor.preview
                assets: editor.assets
                compact: editor.compact
                onAssetDragged: (asset, scenePosition) => {
                    editor.draggedAsset = asset
                    editor.dragPosition = editor.mapFromItem(null, scenePosition.x, scenePosition.y)
                    timeline.previewAssetDrop(asset, scenePosition)
                }
                onAssetDropped: (assetId, scenePosition) => {
                    editor.draggedAsset = null
                    timeline.dropAsset(assetId, scenePosition)
                }
                onAssetDragCanceled: {
                    editor.draggedAsset = null
                    timeline.cancelAssetDrop()
                }
            }

            ProgramMonitor {
                id: programMonitor
                symbolFont: editor.symbolFont
                visible: editor.subtitleWorkspace || (editor.videoWorkspace
                    && (!editor.compact || workspaceTabs.currentIndex === 1))
                smallPreview: editor.subtitleWorkspace
                Layout.row: 0
                Layout.column: editor.subtitleMonitorBeside || (editor.videoWorkspace && !editor.compact) ? 1 : 0
                Layout.fillWidth: !editor.subtitleMonitorBeside
                Layout.fillHeight: !editor.subtitleWorkspace
                Layout.alignment: Qt.AlignTop
                Layout.preferredWidth: editor.subtitleMonitorBeside ? Math.min(336, editor.width * 0.30) : -1
                Layout.preferredHeight: editor.subtitleWorkspace
                    ? Math.min(editor.subtitleMonitorBeside ? 245 : 118, editor.height * 0.27) : -1
                theme: editor.theme
                preview: editor.preview
                compact: editor.compact
                clipCount: (editor.project.clips || []).length
                canvasRatio: editor.canvasRatio
                canvasResolution: Qt.size(editor.canvas.width || 1280, editor.canvas.height || 720)
                canvasBackground: editor.canvas.background || editor.theme.monitorCanvas
                canvasSize: editor.canvasSize
            }

            ProjectInspector {
                id: inspector
                visible: editor.videoWorkspace && (!editor.compact || workspaceTabs.currentIndex === 2)
                Layout.row: 0
                Layout.column: editor.compact ? 0 : 2
                Layout.fillWidth: editor.compact
                Layout.fillHeight: true
                Layout.preferredWidth: Math.min(274, editor.width * 0.27)
                theme: editor.theme
                project: editor.project
                canvas: editor.canvas
                canvasSize: editor.canvasSize
                store: editor.store
            }

            SubtitleWorkspace {
                id: subtitleEditor
                visible: editor.subtitleWorkspace
                Layout.row: editor.subtitleMonitorBeside ? 0 : 1
                Layout.column: 0
                Layout.fillWidth: true
                Layout.fillHeight: true
                theme: editor.theme
                store: editor.store
                project: editor.project
                positionUs: editor.preview.positionUs
                subtitle: timeline.selectedSubtitle
                selectionEditable: timeline.selectionEditable
                shortcutsEnabled: editor.shortcutsAvailable
                importAvailable: editor.subtitleImportAvailable
                quranFont: editor.quranFont
                onSaved: clipId => timeline.selectSubtitle(clipId)
                onPlacementRejected: message => {
                    editor.toastedPlacementError = message
                    placementToast.show(message)
                }
                onImportRequested: editor.srtImportRequested()
            }

            TranslationWorkspace {
                id: translationEditor
                visible: editor.translationWorkspace
                Layout.row: 0
                Layout.column: 0
                Layout.fillWidth: true
                Layout.fillHeight: true
                theme: editor.theme
                store: editor.store
                subtitle: timeline.selectedSubtitle
                selectionEditable: timeline.selectionEditable
            }

            ExportWorkspace {
                visible: editor.exportWorkspace
                Layout.row: 0
                Layout.column: 0
                Layout.fillWidth: true
                Layout.fillHeight: true
                theme: editor.theme
                videoAvailable: editor.videoExportAvailable
                subtitleAvailable: editor.subtitleExportAvailable
                chaptersAvailable: editor.chapterExportAvailable
                onRequested: format => editor.exportRequested(format)
            }

            TimelineView {
                id: timeline
                nextSubtitleStartUs: editor.subtitleWorkspace ? subtitleEditor.nextStartUs : -1
                linkSequence: linkShortcut.sequence
                splitSequence: splitShortcut.sequence
                splitShortcutText: splitShortcut.nativeText
                duplicateSequence: duplicateShortcut.sequence
                duplicateShortcutText: duplicateShortcut.nativeText
                deleteSequence: deleteShortcut.sequence
                backspaceSequence: backspaceShortcut.sequence
                linkShortcutText: linkShortcut.nativeText
                deleteShortcutText: deleteShortcut.nativeText + " / " + backspaceShortcut.nativeText
                timelineMedia: editor.timelineMedia
                symbolFont: editor.symbolFont
                navigationShortcutsEnabled: editor.shortcutsAvailable
                visible: !editor.exportWorkspace
                Layout.row: editor.sideBySide ? 0 : editor.subtitleWorkspace && !editor.subtitleMonitorBeside ? 2 : 1
                Layout.column: editor.sideBySide ? 1 : 0
                Layout.columnSpan: editor.videoWorkspace && !editor.compact ? 3 : editor.subtitleMonitorBeside ? 2 : 1
                Layout.fillWidth: true
                Layout.fillHeight: editor.sideBySide
                Layout.minimumHeight: editor.subtitleWorkspace && editor.height < 500 ? 94 : editor.compact ? 142 : 130
                Layout.preferredHeight: Math.min(editor.compact ? 190 : 236, editor.height * (editor.subtitleWorkspace ? 0.28 : 0.32))
                theme: editor.theme
                store: editor.store
                preview: editor.preview
                project: editor.project
                canvas: editor.canvas
                assets: editor.assets
                compact: editor.compact
            }
        }

        TabBar {
            id: workspaceTabs
            visible: editor.videoWorkspace && editor.compact
            Layout.fillWidth: true
            currentIndex: 1
            spacing: 2
            background: Rectangle { color: editor.theme.bg }

            WorkspaceTab { objectName: "mediaTab"; text: qsTrId("editor.workspace.media") }
            WorkspaceTab { objectName: "workspaceTab"; text: qsTrId("editor.workspace.edit") }
            WorkspaceTab { objectName: "inspectorTab"; text: qsTrId("editor.inspector.title") }
        }
    }

    CanvasOfferDialog {
        id: canvasOffer
        store: editor.store
        theme: editor.theme
    }

    Rectangle {
        objectName: "mediaDragPreview"
        visible: Boolean(editor.draggedAsset)
        z: 1
        x: Math.max(0, Math.min(editor.dragPosition.x + 14, editor.width - width))
        y: Math.max(0, Math.min(editor.dragPosition.y + 14, editor.height - height))
        width: Math.min(220, dragName.implicitWidth + 20)
        height: 34
        radius: 4
        color: editor.theme.elevated
        border.color: editor.theme.accent

        Label {
            id: dragName
            anchors.fill: parent
            anchors.leftMargin: 10
            anchors.rightMargin: 10
            elide: Text.ElideRight
            verticalAlignment: Text.AlignVCenter
            color: editor.theme.text
            text: editor.draggedAsset?.name || ""
        }
    }
}
