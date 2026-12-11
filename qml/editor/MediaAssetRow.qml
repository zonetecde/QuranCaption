pragma ComponentBehavior: Bound

import QtQuick
import QtQuick.Controls
import QtQuick.Layouts
import "../components"
import "../timeline"

AppItemDelegate {
    id: assetRow
    required property var bin
    required property var modelData
    readonly property var streams: modelData.streams ?? []
    readonly property var stream: streams.find(s => s.kind === "video") ?? streams[0]
    readonly property bool video: stream?.kind === "video"
    readonly property real durationUs: stream?.durationUs ?? 0
    signal menuRequested(point position)
    theme: bin.theme
    objectName: "mediaAsset-" + modelData.id
    text: modelData.name
    Accessible.description: metadata.text
    highlighted: modelData.id === bin.selectedAsset?.id
    height: 58
    padding: 6
    onClicked: bin.selectedAssetId = modelData.id
    onDoubleClicked: bin.insertAtPlayhead(modelData.id)
    onPressAndHold: menuRequested(Qt.point(width / 2, height / 2))
    Keys.onMenuPressed: menuRequested(Qt.point(width / 2, height / 2))
    TapHandler {
        acceptedButtons: Qt.RightButton
        onTapped: point => assetRow.menuRequested(point.position)
    }
    background: Rectangle {
        radius: 6
        color: assetRow.highlighted ? Qt.tint(assetRow.theme.surface, Qt.alpha(assetRow.theme.accent, 0.13))
            : assetRow.hovered ? assetRow.theme.surface : "transparent"
        border.width: assetRow.visualFocus ? 2 : 1
        border.color: assetRow.visualFocus ? assetRow.theme.accent : assetRow.highlighted ? assetRow.theme.line : "transparent"
    }
    contentItem: RowLayout {
        spacing: 8
        Rectangle {
            Layout.preferredWidth: assetRow.width < 175 ? 40 : 64
            Layout.preferredHeight: 40
            radius: 4
            color: assetRow.theme.bg
            Label {
                anchors.centerIn: parent
                visible: Boolean(assetRow.bin.symbolFont) && !preview.peaks.length
                text: assetRow.video ? "movie" : "graphic_eq"
                font.family: assetRow.bin.symbolFont
                font.pixelSize: 20
                color: assetRow.theme.muted
                Accessible.ignored: true
            }
            TimelineClipMedia {
                id: preview
                anchors.fill: parent
                anchors.margins: 2
                media: assetRow.bin.media
                assetId: assetRow.modelData.id
                kind: assetRow.stream?.kind ?? ""
                sourceDurationUs: assetRow.durationUs
                sourceStartUs: 0
                clipStartUs: 0
                viewportStartUs: 0
                clipEndUs: sourceDurationUs
                viewportEndUs: clipEndUs
                pixelsPerSecond: width * 1000000 / Math.max(1, sourceDurationUs)
                waveformColor: assetRow.theme.accent
                inViewport: assetRow.visible && assetRow.ListView.view && assetRow.y + assetRow.height > assetRow.ListView.view.contentY
                    && assetRow.y < assetRow.ListView.view.contentY + assetRow.ListView.view.height
            }
        }
        ColumnLayout {
            Layout.fillWidth: true
            spacing: 2
            Label {
                Layout.fillWidth: true
                objectName: "mediaAssetName"
                text: assetRow.text
                elide: Text.ElideMiddle
                font.weight: Font.DemiBold
                color: assetRow.theme.text
            }
            Label {
                id: metadata
                Layout.fillWidth: true
                text: (assetRow.video ? qsTrId("editor.timeline.video") : qsTrId("editor.timeline.audio"))
                    + " · " + assetRow.bin.timeLabel(assetRow.durationUs, false)
                font.pixelSize: 12
                color: assetRow.theme.secondaryText
                elide: Text.ElideRight
            }
        }
    }
    DragHandler {
        acceptedDevices: PointerDevice.Mouse
        target: null
        cursorShape: Qt.ClosedHandCursor
        onCentroidChanged: {
            if (active)
                assetRow.bin.assetDragged(assetRow.modelData, centroid.scenePosition)
        }
        onGrabChanged: (transition, eventPoint) => {
            if (transition === PointerDevice.GrabExclusive) {
                assetRow.bin.selectedAssetId = assetRow.modelData.id
                assetRow.bin.assetDragged(assetRow.modelData, eventPoint.scenePosition)
            } else if (transition === PointerDevice.UngrabExclusive) {
                assetRow.bin.assetDropped(assetRow.modelData.id, eventPoint.scenePosition)
            } else if (transition === PointerDevice.CancelGrabExclusive) {
                assetRow.bin.assetDragCanceled()
            }
        }
    }
}
