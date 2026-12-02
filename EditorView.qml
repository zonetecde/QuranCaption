pragma ComponentBehavior: Bound

import QtQuick
import QtQuick.Controls
import QtQuick.Layouts

Item {
    id: editor

    required property var project
    required property var store
    required property var preview
    required property var theme
    property var timelineMedia: null

    readonly property bool compact: width < 800 || height < 420
    readonly property bool sideBySide: compact && width >= 600 && width > height * 1.35
    readonly property var canvas: project && project.canvas ? project.canvas : ({})
    readonly property real canvasRatio: canvas.width && canvas.height ? canvas.width / canvas.height : 16 / 9
    readonly property string canvasSize: canvas.width && canvas.height
        ? qsTrId("editor.canvas.dimensions").arg(canvas.width).arg(canvas.height) : "—"
    readonly property var assets: Array.from(project.assets || [])
    readonly property bool shortcutsAvailable: shortcutsEnabled && !mediaBin.choosingFile && !timeline.contextMenuOpen
    property bool shortcutsEnabled: true
    property var draggedAsset: null
    property point dragPosition

    Shortcut {
        sequence: "Space"
        enabled: editor.shortcutsAvailable
        autoRepeat: false
        onActivated: editor.preview.togglePlayback()
    }

    Shortcut {
        sequences: ["Return", "Enter"]
        enabled: editor.shortcutsAvailable && Boolean(mediaBin.selectedAsset)
        autoRepeat: false
        onActivated: mediaBin.insertAtPlayhead()
    }

    Shortcut {
        id: deleteShortcut
        sequence: "Delete"
        enabled: editor.shortcutsAvailable && timeline.hasClipSelection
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
        implicitHeight: 48
        contentItem: Label {
            text: tab.text
            color: tab.checked ? editor.theme.accent : editor.theme.muted
            horizontalAlignment: Text.AlignHCenter
            verticalAlignment: Text.AlignVCenter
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
            text: editor.store.errorMessage || editor.preview.errorMessage
            color: editor.theme.error
            wrapMode: Text.Wrap
        }

        GridLayout {
            Layout.fillWidth: true
            Layout.fillHeight: true
            columns: editor.compact ? (editor.sideBySide ? 2 : 1) : 3
            uniformCellWidths: editor.sideBySide
            columnSpacing: 6
            rowSpacing: 6

            MediaBin {
                id: mediaBin
                visible: !editor.compact || workspaceTabs.currentIndex === 0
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
                visible: !editor.compact || workspaceTabs.currentIndex === 1
                Layout.row: 0
                Layout.column: editor.compact ? 0 : 1
                Layout.fillWidth: true
                Layout.fillHeight: true
                theme: editor.theme
                preview: editor.preview
                compact: editor.compact
                clipCount: (editor.project.clips || []).length
                canvasRatio: editor.canvasRatio
                canvasSize: editor.canvasSize
            }

            ProjectInspector {
                visible: !editor.compact || workspaceTabs.currentIndex === 2
                Layout.row: 0
                Layout.column: editor.compact ? 0 : 2
                Layout.fillWidth: editor.compact
                Layout.fillHeight: true
                Layout.preferredWidth: Math.min(274, editor.width * 0.27)
                theme: editor.theme
                project: editor.project
                canvas: editor.canvas
                canvasSize: editor.canvasSize
            }

            TimelineView {
                id: timeline
                linkSequence: linkShortcut.sequence
                deleteSequence: deleteShortcut.sequence
                backspaceSequence: backspaceShortcut.sequence
                linkShortcutText: linkShortcut.nativeText
                deleteShortcutText: deleteShortcut.nativeText + " / " + backspaceShortcut.nativeText
                timelineMedia: editor.timelineMedia
                Layout.row: editor.sideBySide ? 0 : 1
                Layout.column: editor.sideBySide ? 1 : 0
                Layout.columnSpan: editor.compact ? 1 : 3
                Layout.fillWidth: true
                Layout.fillHeight: editor.sideBySide
                Layout.minimumHeight: editor.compact ? 142 : 130
                Layout.preferredHeight: Math.min(editor.compact ? 190 : 236, editor.height * 0.32)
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
            visible: editor.compact
            Layout.fillWidth: true
            currentIndex: 1
            spacing: 2
            background: Rectangle { color: editor.theme.bg }

            WorkspaceTab { objectName: "mediaTab"; text: qsTrId("editor.workspace.media") }
            WorkspaceTab { objectName: "workspaceTab"; text: qsTrId("editor.workspace.edit") }
            WorkspaceTab { objectName: "inspectorTab"; text: qsTrId("editor.inspector.title") }
        }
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
