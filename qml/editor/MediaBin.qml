pragma ComponentBehavior: Bound

import QtQuick
import QtQuick.Controls
import QtQuick.Layouts
import QtQuick.Dialogs
import "../components"

EditorPanel {
    id: mediaBin
    objectName: "mediaBin"

    required property var store
    required property var preview
    required property var assets
    required property bool compact

    readonly property var selectedAsset: assets.find(asset => asset.id === selectedAssetId) || assets[0]
    readonly property bool choosingFile: mediaPicker.visible
    property string selectedAssetId: ""

    signal assetDragged(var asset, point scenePosition)
    signal assetDropped(string assetId, point scenePosition)
    signal assetDragCanceled()

    /** Inserts the current bin selection at the program playhead. */
    function insertAtPlayhead() {
        if (selectedAsset)
            store.insertAsset(selectedAsset.id, preview.positionUs)
    }

    FileDialog {
        id: mediaPicker
        objectName: "mediaFileDialog"
        title: qsTrId("editor.mediaBin.import")
        fileMode: FileDialog.OpenFile
        nameFilters: [qsTrId("editor.mediaBin.mediaFilter"), qsTrId("editor.mediaBin.allFilter")]
        onAccepted: mediaBin.store.importMedia(selectedFile)
    }

    ColumnLayout {
        anchors.fill: parent
        anchors.margins: 1
        spacing: 0

        EditorPanelHeading { theme: mediaBin.theme; text: qsTrId("editor.mediaBin.title") }

        AppButton {
            objectName: "importMediaButton"
            Layout.fillWidth: true
            Layout.leftMargin: 8
            Layout.rightMargin: 8
            Layout.minimumHeight: mediaBin.compact ? 48 : 32
            text: mediaBin.store.importing ? qsTrId("editor.mediaBin.importing") : qsTrId("editor.mediaBin.import")
            enabled: !mediaBin.store.importing
            onClicked: mediaPicker.open()
        }

        Label {
            visible: bin.count === 0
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
            visible: count > 0
            Layout.fillWidth: true
            Layout.fillHeight: true
            Layout.margins: 8
            clip: true
            model: mediaBin.assets
            ScrollBar.vertical: ScrollBar { }

            delegate: AppItemDelegate {
                theme: mediaBin.theme
                id: assetRow
                required property var modelData
                objectName: "mediaAsset-" + modelData.id
                width: bin.width
                height: mediaBin.compact ? 48 : 34
                text: modelData.name
                highlighted: Boolean(mediaBin.selectedAsset) && modelData.id === mediaBin.selectedAsset.id
                onClicked: mediaBin.selectedAssetId = modelData.id

                DragHandler {
                    acceptedDevices: PointerDevice.Mouse
                    target: null
                    cursorShape: Qt.ClosedHandCursor
                    onCentroidChanged: {
                        if (active)
                            mediaBin.assetDragged(assetRow.modelData, centroid.scenePosition)
                    }
                    onGrabChanged: (transition, eventPoint) => {
                        if (transition === PointerDevice.GrabExclusive) {
                            mediaBin.selectedAssetId = assetRow.modelData.id
                            mediaBin.assetDragged(assetRow.modelData, eventPoint.scenePosition)
                        } else if (transition === PointerDevice.UngrabExclusive) {
                            mediaBin.assetDropped(assetRow.modelData.id, eventPoint.scenePosition)
                        } else if (transition === PointerDevice.CancelGrabExclusive) {
                            mediaBin.assetDragCanceled()
                        }
                    }
                }
            }
        }

        AppButton {
            objectName: "insertMediaButton"
            Layout.fillWidth: true
            Layout.margins: 8
            Layout.minimumHeight: mediaBin.compact ? 48 : 32
            visible: bin.count > 0
            enabled: Boolean(mediaBin.selectedAsset)
            text: qsTrId("editor.mediaBin.insert")
            onClicked: mediaBin.insertAtPlayhead()
        }
    }
}
