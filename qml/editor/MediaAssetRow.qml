pragma ComponentBehavior: Bound

import QtQuick
import QtQuick.Controls
import QtQuick.Layouts
import "../components"
import "../media"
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
    height: 52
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
        color: assetRow.highlighted ? Qt.tint(assetRow.theme.panel, Qt.alpha(assetRow.theme.accent, 0.1))
            : assetRow.hovered ? Qt.darker(assetRow.theme.panel, 1.1) : assetRow.theme.panel
        border.width: assetRow.visualFocus || assetRow.highlighted ? 2 : 1
        border.color: assetRow.visualFocus || assetRow.highlighted ? assetRow.theme.accent
            : assetRow.hovered ? Qt.alpha(assetRow.theme.accent, 0.5) : assetRow.theme.line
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
                text: assetRow.modelData.stillImage ? "image" : assetRow.video ? "movie" : "graphic_eq"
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
                font.weight: Font.Medium
                color: assetRow.theme.text
            }
            Label {
                id: metadata
                Layout.fillWidth: true
                text: assetRow.modelData.stillImage ? qsTrId("media.source.image")
                    : (assetRow.video ? qsTrId("editor.timeline.video") : qsTrId("editor.timeline.audio"))
                        + " · " + assetRow.bin.timeLabel(assetRow.durationUs, false)
                font.pixelSize: 11
                color: assetRow.theme.muted
                elide: Text.ElideRight
            }
        }
    }
    MediaDragHandler {
        acceptedDevices: PointerDevice.Mouse
        onActiveChanged: { if (active) assetRow.bin.selectedAssetId = assetRow.modelData.id }
        onMoved: position => assetRow.bin.assetDragged(assetRow.modelData, position)
        onDropped: position => assetRow.bin.assetDropped(assetRow.modelData.id, position)
        onDragCanceled: assetRow.bin.assetDragCanceled()
    }
}
