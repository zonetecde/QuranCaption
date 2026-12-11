pragma ComponentBehavior: Bound

import QtQuick
import QtQuick.Controls
import QtQuick.Layouts
import QtQuick.Dialogs
import "../components"
import "../app"
import "../media"

EditorPanel {
    id: mediaBin
    objectName: "mediaBin"

    required property var store
    required property var preview
    required property var assets
    required property bool compact

    required property var media
    property var transfer: null
    required property var clips
    required property var timeLabel
    required property string symbolFont
    required property string insertShortcutText
    property string dialogAssetId
    readonly property var selectedAsset: assets.find(asset => asset.id === selectedAssetId) || assets[0]
    readonly property bool choosingFile: mediaPicker.visible || commands.visible
    property string selectedAssetId: ""

    signal assetDragged(var asset, point scenePosition)
    signal assetDropped(string assetId, point scenePosition)
    signal assetDragCanceled()

    /** @param {string} [assetId] The bin item to insert at the playhead, defaulting to the selection. */
    function insertAtPlayhead(assetId = selectedAsset?.id) {
        if (assetId)
            store.insertAsset(assetId, preview.positionUs)
    }

    FileDialog {
        id: mediaPicker
        objectName: "mediaFileDialog"
        title: mediaBin.dialogAssetId ? qsTrId("editor.mediaBin.relocate") : qsTrId("editor.mediaBin.import")
        fileMode: FileDialog.OpenFile
        nameFilters: [qsTrId("editor.mediaBin.mediaFilter"), qsTrId("editor.mediaBin.allFilter")]
        onAccepted: {
            if (mediaBin.dialogAssetId)
                mediaBin.store.importMedia(selectedFile, mediaBin.dialogAssetId)
            else
                mediaBin.store.importMedia(selectedFile)
        }
    }

    MediaAssetMenu {
        id: commands
        bin: mediaBin
        onRelocateRequested: assetId => { mediaBin.dialogAssetId = assetId; mediaPicker.open() }
    }

    ColumnLayout {
        anchors.fill: parent
        anchors.margins: 1
        spacing: 0

        RowLayout {
            Layout.fillWidth: true
            Layout.margins: 8
            spacing: 4
            Label {
                Layout.fillWidth: true
                text: qsTrId("editor.mediaBin.title")
                font.pixelSize: mediaBin.theme.sectionSize
                font.weight: Font.DemiBold
                color: mediaBin.theme.text
                elide: Text.ElideRight
            }
            ProjectPrimaryButton {
                objectName: "importMediaButton"
                theme: mediaBin.theme
                readonly property string label: mediaBin.store.importing
                    ? qsTrId("editor.mediaBin.importing") : qsTrId("editor.mediaBin.import")
                Accessible.name: label
                ToolTip.visible: hovered || visualFocus
                ToolTip.text: label
                implicitWidth: mediaBin.symbolFont ? implicitHeight : contentItem.implicitWidth + 12
                implicitHeight: mediaBin.compact ? 48 : 32
                horizontalPadding: 4
                verticalPadding: 2
                text: mediaBin.symbolFont ? "add" : label
                font.family: mediaBin.symbolFont || Qt.application.font.family
                font.pixelSize: mediaBin.symbolFont ? 22 : 12
                enabled: !mediaBin.store.importing
                onClicked: { mediaBin.dialogAssetId = ""; mediaPicker.open() }
            }
        }
        PendingMediaRow {
            id: pending
            Layout.fillWidth: true
            Layout.leftMargin: 8
            Layout.rightMargin: 8
            transfer: mediaBin.transfer
            theme: mediaBin.theme
            importing: mediaBin.store.importing ?? false
            symbolFont: mediaBin.symbolFont
        }
        Label {
            visible: bin.count === 0 && !pending.visible
            Layout.fillWidth: true
            Layout.fillHeight: true
            Layout.margins: 12
            text: qsTrId("editor.mediaBin.empty")
            color: mediaBin.theme.muted
            horizontalAlignment: Text.AlignHCenter
            verticalAlignment: Text.AlignVCenter
            wrapMode: Text.WordWrap
        }

        ListView {
            id: bin
            objectName: "mediaAssets"
            visible: count > 0 || pending.visible
            Layout.fillWidth: true
            Layout.fillHeight: true
            Layout.margins: 8
            clip: true
            model: mediaBin.assets
            ScrollBar.vertical: ScrollBar { }

            spacing: 4
            delegate: MediaAssetRow {
                id: assetRow
                bin: mediaBin
                width: ListView.view.width
                onMenuRequested: position => {
                    mediaBin.selectedAssetId = modelData.id
                    commands.assetId = modelData.id
                    commands.popup(mediaBin, assetRow.mapToItem(mediaBin, position))
                }
            }
        }

    }
}
