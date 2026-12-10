pragma ComponentBehavior: Bound

import QtQuick
import QtQuick.Controls
import QtQuick.Dialogs
import QtQuick.Layouts
import "../components"

EditorPanel {
    id: inspector
    objectName: "inspector"

    required property var project
    required property var canvas
    required property string canvasSize

    property var store: null
    readonly property var statuses: ({
        notSet: qsTrId("project.status.none"),
        toCaption: qsTrId("project.status.toCaption"),
        toTranslate: qsTrId("project.status.toTranslate"),
        toReview: qsTrId("project.status.toReview"),
        toExport: qsTrId("project.status.toExport"),
        exported: qsTrId("project.status.exported")
    })

    ColorDialog {
        id: backgroundPicker
        objectName: "canvasBackgroundDialog"
        title: qsTrId("editor.canvas.background")
        onAccepted: inspector.store.setCanvasBackground(selectedColor)
    }

    ColumnLayout {
        anchors.fill: parent
        anchors.margins: 1
        spacing: 0

        EditorPanelHeading { theme: inspector.theme; text: qsTrId("editor.inspector.title") }

        ScrollView {
            id: details
            Layout.fillWidth: true
            Layout.fillHeight: true
            contentWidth: availableWidth
            clip: true

            ColumnLayout {
                width: details.availableWidth
                spacing: 0

                EditorPanelHeading { theme: inspector.theme; text: qsTrId("editor.inspector.project") }

                AppButton {
                    objectName: "canvasBackgroundButton"
                    visible: Boolean(inspector.store?.setCanvasBackground)
                    Layout.leftMargin: 12
                    Layout.topMargin: 4
                    text: qsTrId("editor.canvas.background")
                    onClicked: {
                        backgroundPicker.selectedColor = inspector.canvas.background || inspector.theme.monitorCanvas
                        backgroundPicker.open()
                    }
                }

                Repeater {
                    model: inspector.project ? [
                        { name: qsTrId("project.field.workflow"), value: inspector.project.initialWorkflow === "recitation"
                            ? qsTrId("project.workflow.recitation") : qsTrId("project.workflow.captionVideo") },
                        { name: qsTrId("project.field.status"), value: inspector.statuses[inspector.project.projectStatus]
                            || inspector.statuses.notSet },
                        { name: qsTrId("project.field.canvas"), value: inspector.canvasSize, key: "inspectionCanvas" },
                        { name: qsTrId("project.field.frameRate"), key: "inspectionFrameRate",
                            value: inspector.canvas.fpsNum && inspector.canvas.fpsDen
                                ? qsTrId("editor.canvas.frameRate").arg((inspector.canvas.fpsNum / inspector.canvas.fpsDen)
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
                            color: inspector.theme.muted
                        }
                        Label {
                            objectName: setting.modelData.key || ""
                            Layout.fillWidth: true
                            text: setting.modelData.value
                            color: inspector.theme.text
                            horizontalAlignment: Text.AlignRight
                            elide: Text.ElideRight
                        }
                    }
                }
            }
        }
    }
}
