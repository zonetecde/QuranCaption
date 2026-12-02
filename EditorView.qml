pragma ComponentBehavior: Bound

import QtQuick
import QtQuick.Controls
import QtQuick.Layouts

Item {
    id: editor

    required property var project
    required property var theme

    readonly property bool compact: width < 800 || height < 420
    readonly property bool sideBySide: compact && width >= 600 && width > height * 1.35
    readonly property var canvas: project && project.canvas ? project.canvas : ({})
    readonly property real canvasRatio: canvas.width && canvas.height ? canvas.width / canvas.height : 16 / 9
    readonly property string canvasSize: canvas.width && canvas.height
        ? qsTrId("editor.canvas.dimensions").arg(canvas.width).arg(canvas.height) : "—"
    readonly property var statuses: ({
        notSet: qsTrId("project.status.none"),
        toCaption: qsTrId("project.status.toCaption"),
        toTranslate: qsTrId("project.status.toTranslate"),
        toReview: qsTrId("project.status.toReview"),
        toExport: qsTrId("project.status.toExport"),
        exported: qsTrId("project.status.exported")
    })

    component Panel: Rectangle {
        color: editor.theme.panel
        border.color: editor.theme.line
        radius: 5
        clip: true
    }

    component PanelHeading: Label {
        Layout.fillWidth: true
        Layout.leftMargin: 12
        Layout.rightMargin: 12
        Layout.preferredHeight: 38
        verticalAlignment: Text.AlignVCenter
        color: editor.theme.text
        font.weight: Font.DemiBold
        elide: Text.ElideRight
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

        GridLayout {
            Layout.fillWidth: true
            Layout.fillHeight: true
            columns: editor.compact ? (editor.sideBySide ? 2 : 1) : 3
            uniformCellWidths: editor.sideBySide
            columnSpacing: 6
            rowSpacing: 6

            Panel {
                objectName: "mediaBin"
                visible: !editor.compact || workspaceTabs.currentIndex === 0
                Layout.row: 0
                Layout.column: 0
                Layout.fillWidth: editor.compact
                Layout.fillHeight: true
                Layout.preferredWidth: Math.min(232, editor.width * 0.22)

                ColumnLayout {
                    anchors.fill: parent
                    anchors.margins: 1
                    spacing: 0

                    PanelHeading { text: qsTrId("editor.mediaBin.title") }

                    Label {
                        Layout.fillWidth: true
                        Layout.fillHeight: true
                        Layout.margins: 12
                        text: qsTrId("editor.mediaBin.empty")
                        color: editor.theme.muted
                        horizontalAlignment: Text.AlignHCenter
                        verticalAlignment: Text.AlignVCenter
                        wrapMode: Text.WordWrap
                    }
                }
            }

            Panel {
                objectName: "monitor"
                visible: !editor.compact || workspaceTabs.currentIndex === 1
                Layout.row: 0
                Layout.column: editor.compact ? 0 : 1
                Layout.fillWidth: true
                Layout.fillHeight: true

                ColumnLayout {
                    anchors.fill: parent
                    anchors.margins: 1
                    spacing: 0

                    RowLayout {
                        Layout.fillWidth: true
                        spacing: 0

                        PanelHeading { text: qsTrId("editor.monitor.title") }
                        Label {
                            Layout.rightMargin: 12
                            text: editor.canvasSize
                            color: editor.theme.muted
                        }
                    }

                    Rectangle {
                        id: preview
                        Layout.fillWidth: true
                        Layout.fillHeight: true
                        color: editor.theme.bg

                        Rectangle {
                            objectName: "programCanvas"
                            anchors.centerIn: parent
                            width: Math.max(0, Math.min(preview.width - 24, (preview.height - 20) * editor.canvasRatio))
                            height: width / editor.canvasRatio
                            color: editor.theme.monitorCanvas
                            border.color: editor.theme.line
                        }
                    }

                    Label {
                        Layout.fillWidth: true
                        Layout.preferredHeight: 29
                        text: qsTrId("editor.monitor.empty")
                        color: editor.theme.muted
                        horizontalAlignment: Text.AlignHCenter
                        verticalAlignment: Text.AlignVCenter
                    }
                }
            }

            Panel {
                objectName: "inspector"
                visible: !editor.compact || workspaceTabs.currentIndex === 2
                Layout.row: 0
                Layout.column: editor.compact ? 0 : 2
                Layout.fillWidth: editor.compact
                Layout.fillHeight: true
                Layout.preferredWidth: Math.min(274, editor.width * 0.27)

                ColumnLayout {
                    anchors.fill: parent
                    anchors.margins: 1
                    spacing: 0

                    PanelHeading { text: qsTrId("editor.inspector.title") }

                    ScrollView {
                        id: details
                        Layout.fillWidth: true
                        Layout.fillHeight: true
                        contentWidth: availableWidth
                        clip: true

                        ColumnLayout {
                            width: details.availableWidth
                            spacing: 0

                            PanelHeading { text: qsTrId("editor.inspector.project") }

                            Repeater {
                                model: editor.project ? [
                                    { name: qsTrId("project.field.workflow"), value: editor.project.initialWorkflow === "recitation"
                                        ? qsTrId("project.workflow.recitation") : qsTrId("project.workflow.captionVideo") },
                                    { name: qsTrId("project.field.status"), value: editor.statuses[editor.project.projectStatus]
                                        || editor.statuses.notSet },
                                    { name: qsTrId("project.field.canvas"), value: editor.canvasSize, key: "inspectionCanvas" },
                                    { name: qsTrId("project.field.frameRate"), key: "inspectionFrameRate",
                                        value: editor.canvas.fpsNum && editor.canvas.fpsDen
                                            ? qsTrId("editor.canvas.frameRate").arg((editor.canvas.fpsNum / editor.canvas.fpsDen)
                                                .toLocaleString(Qt.locale(), "g", 5)) : "—" }
                                ] : []

                                RowLayout {
                                    id: setting
                                    required property var modelData
                                    Layout.fillWidth: true
                                    Layout.leftMargin: 12
                                    Layout.rightMargin: 12
                                    Layout.minimumHeight: 30
                                    spacing: 8

                                    Label {
                                        text: setting.modelData.name
                                        color: editor.theme.muted
                                    }
                                    Label {
                                        objectName: setting.modelData.key || ""
                                        Layout.fillWidth: true
                                        text: setting.modelData.value
                                        color: editor.theme.text
                                        horizontalAlignment: Text.AlignRight
                                        elide: Text.ElideRight
                                    }
                                }
                            }
                        }
                    }
                }
            }

            Panel {
                objectName: "timeline"
                Layout.row: editor.sideBySide ? 0 : 1
                Layout.column: editor.sideBySide ? 1 : 0
                Layout.columnSpan: editor.compact ? 1 : 3
                Layout.fillWidth: true
                Layout.fillHeight: editor.sideBySide
                Layout.minimumHeight: 130
                Layout.preferredHeight: Math.min(editor.compact ? 190 : 236, editor.height * 0.32)

                ColumnLayout {
                    anchors.fill: parent
                    anchors.margins: 1
                    spacing: 0

                    RowLayout {
                        Layout.fillWidth: true
                        spacing: 0

                        PanelHeading { text: qsTrId("editor.timeline.title") }
                        Label {
                            Layout.rightMargin: 12
                            text: "00:00:00:00"
                            color: editor.theme.text
                            font.family: "monospace"
                        }
                    }

                    Item {
                        id: timelineLanes
                        readonly property int gutterWidth: editor.compact ? 94 : 140
                        Layout.fillWidth: true
                        Layout.fillHeight: true

                        ColumnLayout {
                            anchors.fill: parent
                            spacing: 1

                            Rectangle {
                                Layout.fillWidth: true
                                Layout.preferredHeight: 22
                                color: editor.theme.elevated

                                Repeater {
                                    model: ["00:00", "00:05", "00:10", "00:15"]
                                    Label {
                                        id: tick
                                        required property int index
                                        required property string modelData
                                        x: timelineLanes.gutterWidth + 6
                                            + tick.index * (timelineLanes.width - timelineLanes.gutterWidth) / 4
                                        anchors.verticalCenter: parent.verticalCenter
                                        text: tick.modelData
                                        color: editor.theme.muted
                                        font.family: "monospace"
                                        font.pixelSize: 11
                                    }
                                }
                            }

                            // Lane labels mark track types while the project has no timeline tracks.
                            Repeater {
                                model: [qsTrId("editor.timeline.subtitles"), qsTrId("editor.timeline.video"), qsTrId("editor.timeline.audio")]
                                RowLayout {
                                    id: lane
                                    required property int index
                                    required property string modelData
                                    Layout.fillWidth: true
                                    Layout.fillHeight: true
                                    spacing: 0

                                    Label {
                                        Layout.preferredWidth: timelineLanes.gutterWidth
                                        leftPadding: 12
                                        text: lane.modelData
                                        color: editor.theme.muted
                                        elide: Text.ElideRight
                                    }
                                    Rectangle {
                                        Layout.fillWidth: true
                                        Layout.fillHeight: true
                                        color: lane.index % 2 ? editor.theme.bg : editor.theme.surface
                                    }
                                }
                            }
                        }

                        Repeater {
                            model: 4
                            Rectangle {
                                id: rulerLine
                                required property int index
                                x: timelineLanes.gutterWidth
                                    + rulerLine.index * (timelineLanes.width - timelineLanes.gutterWidth) / 4
                                y: 22
                                height: timelineLanes.height - y
                                width: 1
                                color: rulerLine.index === 0 ? editor.theme.playhead : editor.theme.line
                            }
                        }

                        Label {
                            x: timelineLanes.gutterWidth
                            y: 22
                            width: timelineLanes.width - x
                            height: timelineLanes.height - y
                            text: qsTrId("editor.timeline.empty")
                            color: editor.theme.muted
                            horizontalAlignment: Text.AlignHCenter
                            verticalAlignment: Text.AlignVCenter
                            elide: Text.ElideRight
                        }
                    }
                }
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
}
