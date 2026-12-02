pragma ComponentBehavior: Bound

import QtQuick
import QtQuick.Controls
import QtQuick.Layouts

EditorPanel {
    id: view
    objectName: "timeline"

    required property var store
    required property var preview
    required property var project
    required property var assets
    required property bool compact
    required property var canvas

    readonly property var clips: Array.from(project.clips || [])
    readonly property var links: Array.from(project.avLinks || [])
    readonly property var assetsById: {
        const byId = Object.create(null)
        for (const asset of assets)
            byId[asset.id] = asset
        return byId
    }
    readonly property var clipsByTrack: {
        const byTrack = Object.create(null)
        for (const clip of clips) {
            if (!byTrack[clip.trackId])
                byTrack[clip.trackId] = []
            byTrack[clip.trackId].push(clip)
        }
        return byTrack
    }
    readonly property var lanes: {
        const tracks = Array.from(project.tracks || [])
        const video = tracks.filter(track => track.kind === "video").reverse()
        const audio = tracks.filter(track => track.kind === "audio")
        return [{ id: "", kind: "subtitle" }]
            .concat(video.length ? video : [{ id: "", kind: "video" }])
            .concat(audio.length ? audio : [{ id: "", kind: "audio" }])
    }
    readonly property var selectedLink: links.find(link => link.audioClipId === selectedClipId
        || link.videoClipId === selectedClipId)
    readonly property bool contextMenuOpen: clipMenu.visible
    property string selectedClipId: ""
    property int editEdge: 0
    property real editOffsetUs: 0

    /**
     * Formats project time in minutes and seconds, or as the full playhead timecode.
     * @param {number} timeUs Project time in microseconds.
     * @param {boolean} frames Whether to include the frame field.
     * @returns {string} A time label using padded fields.
     */
    function timeLabel(timeUs, frames) {
        const seconds = Math.floor(timeUs / 1000000)
        const ss = String(seconds % 60).padStart(2, "0")
        const minutes = Math.floor(seconds / 60)
        if (!frames)
            return String(minutes).padStart(2, "0") + ":" + ss
        const fps = canvas.fpsNum / canvas.fpsDen || 30
        const ff = Math.floor((timeUs % 1000000) * fps / 1000000)
        const hh = String(Math.floor(minutes / 60)).padStart(2, "0")
        const mm = String(minutes % 60).padStart(2, "0")
        return hh + ":" + mm + ":" + ss + ":" + String(ff).padStart(2, "0")
    }

    /**
     * Maps a release point to an existing lane of the clip's track type.
     * @param {number} contentY Vertical position in the timeline content.
     * @param {string} kind Track type of the clip being moved.
     * @returns {string} The target track ID or an empty string to keep the track.
     */
    function trackAt(contentY, kind) {
        const row = lanes[Math.floor((contentY - ruler.height) / timeline.trackHeight)]
        return row && row.kind === kind ? row.id : ""
    }

    /**
     * Checks the active selection, including both members of a linked pair.
     * @param {string} clipId Timeline occurrence ID.
     * @returns {boolean} Whether the occurrence is selected.
     */
    function isSelected(clipId) {
        return clipId === selectedClipId || Boolean(selectedLink && (clipId === selectedLink.videoClipId
            || clipId === selectedLink.audioClipId))
    }

    /**
     * Inserts a dragged bin item when released over the editable timeline.
     * @param {string} assetId Bin asset ID.
     * @param {point} scenePosition Release position in the window.
     */
    function dropAsset(assetId, scenePosition) {
        const point = timeline.mapFromItem(null, scenePosition.x, scenePosition.y)
        if (point.x >= timeline.gutterWidth && point.x < timeline.width
            && point.y >= 0 && point.y < timeline.height)
            store.insertAsset(assetId, timeline.timeAt(point.x + timeline.contentX))
    }

    Menu {
        id: clipMenu
        popupType: Popup.Item

        MenuItem {
            objectName: "unlinkClipMenuItem"
            text: qsTrId("editor.timeline.unlink")
            enabled: Boolean(view.selectedLink)
            onTriggered: view.store.unlinkClip(view.selectedClipId)
        }
    }

    ColumnLayout {
        anchors.fill: parent
        anchors.margins: 1
        spacing: 0

        RowLayout {
            Layout.fillWidth: true
            spacing: 0

            EditorPanelHeading { theme: view.theme; text: qsTrId("editor.timeline.title") }
            Label {
                Layout.rightMargin: 12
                text: view.timeLabel(view.preview.positionUs, true)
                color: view.theme.text
                font.family: "monospace"
            }
        }

        Flickable {
            id: timeline
            objectName: "timelineScroll"
            readonly property int gutterWidth: view.compact ? 72 : 116
            readonly property int trackHeight: view.compact ? 42 : 34
            readonly property real pixelsPerSecond: Math.max(30, (width - gutterWidth) / 20)
            readonly property real durationSeconds: Math.max(20, view.preview.durationUs / 1000000 + 10)
            Layout.fillWidth: true
            Layout.fillHeight: true
            clip: true
            boundsBehavior: Flickable.StopAtBounds
            contentWidth: gutterWidth + durationSeconds * pixelsPerSecond
            contentHeight: ruler.height + view.lanes.length * trackHeight
            ScrollBar.horizontal: ScrollBar { }
            ScrollBar.vertical: ScrollBar { }

            /**
             * Converts a horizontal content coordinate to project time.
             * @param {number} contentX Horizontal position including the gutter.
             * @returns {number} The nonnegative time in microseconds.
             */
            function timeAt(contentX) {
                return Math.max(0, Math.round((contentX - gutterWidth) * 1000000 / pixelsPerSecond))
            }

            Column {
                width: timeline.contentWidth

                Rectangle {
                    id: ruler
                    objectName: "timelineRuler"
                    readonly property int firstTick: Math.max(0, Math.floor(timeline.contentX
                        / (timeline.pixelsPerSecond * 5)))
                    width: timeline.contentWidth
                    height: view.compact ? 26 : 22
                    color: view.theme.elevated

                    Repeater {
                        model: Math.ceil(timeline.width / (timeline.pixelsPerSecond * 5)) + 1
                        Label {
                            id: tick
                            required property int index
                            readonly property int seconds: (ruler.firstTick + index) * 5
                            x: timeline.gutterWidth + 5 + seconds * timeline.pixelsPerSecond
                            y: (ruler.height - height) / 2
                            text: view.timeLabel(seconds * 1000000, false)
                            color: view.theme.muted
                            font.family: "monospace"
                            font.pixelSize: 11
                        }
                    }

                    TapHandler {
                        onTapped: eventPoint => {
                            if (eventPoint.position.x >= timeline.contentX + timeline.gutterWidth)
                                view.preview.seek(timeline.timeAt(eventPoint.position.x))
                        }
                    }
                    Rectangle {
                        x: timeline.contentX
                        width: timeline.gutterWidth
                        height: ruler.height
                        color: ruler.color
                    }
                }

                Repeater {
                    model: view.lanes
                    Rectangle {
                        id: lane
                        required property int index
                        required property var modelData
                        width: timeline.contentWidth
                        height: timeline.trackHeight
                        color: index % 2 ? view.theme.bg : view.theme.surface

                        Label {
                            x: timeline.contentX
                            width: timeline.gutterWidth
                            height: lane.height
                            leftPadding: 8
                            verticalAlignment: Text.AlignVCenter
                            text: lane.modelData.kind === "video" ? qsTrId("editor.timeline.video")
                                : lane.modelData.kind === "audio" ? qsTrId("editor.timeline.audio")
                                : qsTrId("editor.timeline.subtitles")
                            color: view.theme.muted
                            elide: Text.ElideRight
                            z: 2
                            background: Rectangle { color: lane.color }
                        }

                        MouseArea {
                            anchors.fill: parent
                            onClicked: mouse => {
                                if (mouse.x < timeline.contentX + timeline.gutterWidth)
                                    return
                                view.selectedClipId = ""
                                view.preview.seek(timeline.timeAt(mouse.x))
                            }
                        }

                        Repeater {
                            model: view.clipsByTrack[lane.modelData.id] || []
                            TimelineClip {
                                required property var modelData
                                clipData: modelData
                                assetName: view.assetsById[modelData.assetId]?.name || ""
                                kind: lane.modelData.kind
                                theme: view.theme
                                store: view.store
                                compact: view.compact
                                selected: view.isSelected(modelData.id)
                                editEdge: view.editEdge
                                offsetUs: selected ? view.editOffsetUs : 0
                                pointerRegion: timeline.contentItem
                                pointerBoundaryX: timeline.contentX + timeline.gutterWidth
                                gutterWidth: timeline.gutterWidth
                                pixelsPerSecond: timeline.pixelsPerSecond
                                height: lane.height - 6
                                onSelectedByUser: view.selectedClipId = modelData.id
                                onContextRequested: scenePosition => {
                                    if (!view.selectedLink)
                                        return
                                    const point = view.mapFromItem(null, scenePosition.x, scenePosition.y)
                                    clipMenu.x = point.x
                                    clipMenu.y = point.y
                                    clipMenu.open()
                                }
                                onDraftChanged: (edge, deltaUs) => {
                                    view.editEdge = edge
                                    view.editOffsetUs = deltaUs
                                }
                                onEditCommitted: (edge, deltaUs, contentY) => {
                                    if (edge === 0)
                                        view.store.moveClip(modelData.id, modelData.inUs + deltaUs,
                                            view.trackAt(contentY, kind))
                                    else
                                        view.store.trimClip(modelData.id, edge < 0,
                                            (edge < 0 ? modelData.inUs : modelData.outUs) + deltaUs)
                                }
                            }
                        }
                    }
                }
            }

            Label {
                visible: view.clips.length === 0
                x: timeline.contentX + timeline.gutterWidth
                y: ruler.height
                width: Math.max(0, timeline.width - timeline.gutterWidth)
                height: Math.max(0, timeline.height - y)
                text: qsTrId("editor.timeline.empty")
                color: view.theme.muted
                horizontalAlignment: Text.AlignHCenter
                verticalAlignment: Text.AlignVCenter
                elide: Text.ElideRight
            }

            Rectangle {
                objectName: "timelinePlayhead"
                readonly property real positionX: timeline.gutterWidth
                    + view.preview.positionUs * timeline.pixelsPerSecond / 1000000
                visible: positionX >= timeline.contentX + timeline.gutterWidth
                x: positionX
                width: 1
                height: Math.max(timeline.contentHeight, timeline.height)
                color: view.theme.playhead
            }
        }
    }
}
