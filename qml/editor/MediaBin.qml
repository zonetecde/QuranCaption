pragma ComponentBehavior: Bound

import QtQuick
import QtQuick.Controls
import QtQuick.Layouts
import QtQuick.Dialogs
import QtQuick.Shapes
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
                visible: Boolean(mediaBin.symbolFont)
                text: "folder_open"
                font.family: mediaBin.symbolFont
                font.pixelSize: 20
                color: mediaBin.theme.accent
                Accessible.ignored: true
            }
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
        Item {
            id: emptyCard
            visible: bin.count === 0 && !pending.visible
            Layout.fillWidth: true
            Layout.fillHeight: true
            Layout.margins: 8
            Layout.maximumHeight: 192
            Shape {
                anchors.fill: parent
                ShapePath {
                    fillColor: "transparent"
                    strokeColor: Qt.tint(mediaBin.theme.line, Qt.alpha(mediaBin.theme.accent, 0.45))
                    strokeStyle: ShapePath.DashLine
                    dashPattern: [3, 3]
                    PathRectangle {
                        x: 0.5
                        y: 0.5
                        width: Math.max(0, emptyCard.width - 1)
                        height: Math.max(0, emptyCard.height - 1)
                        radius: 12
                    }
                }
            }
            ColumnLayout {
                anchors.centerIn: parent
                width: Math.max(0, parent.width - 16)
                spacing: 7
                Rectangle {
                    visible: Boolean(mediaBin.symbolFont) && emptyCard.height >= 90
                    Layout.alignment: Qt.AlignHCenter
                    implicitWidth: 48
                    implicitHeight: 48
                    radius: 14
                    color: Qt.tint(mediaBin.theme.bg, Qt.alpha(mediaBin.theme.accent, 0.14))
                    Label {
                        anchors.centerIn: parent
                        text: "graphic_eq"
                        font.family: mediaBin.symbolFont
                        font.pixelSize: 24
                        color: mediaBin.theme.accent
                        Accessible.ignored: true
                    }
                }
                Label {
                    Layout.fillWidth: true
                    text: qsTrId("editor.mediaBin.empty")
                    color: mediaBin.theme.text
                    font.pixelSize: 14
                    font.weight: Font.DemiBold
                    horizontalAlignment: Text.AlignHCenter
                    wrapMode: Text.WordWrap
                }
            }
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
            ScrollBar.vertical: AppScrollBar { }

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
