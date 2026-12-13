pragma ComponentBehavior: Bound
import QtQuick
import "../components"
import QtQuick.Controls
import "../editor"

AppDialog {
    id: dialog
    required property var store
    required property var theme
    parent: Overlay.overlay
    anchors.centerIn: parent
    modal: true
    title: qsTrId("media.source.properties")
    width: Math.min(400, (parent?.width ?? 420) - 20)
    height: Math.min(410, (parent?.height ?? 430) - 20)
    standardButtons: Dialog.Close
    padding: 16
    background: Rectangle { color: dialog.theme.panel; radius: dialog.theme.panelRadius; border.color: dialog.theme.line }
    contentItem: ProjectInspector {
        theme: dialog.theme
        store: dialog.store
        project: dialog.store.currentProject
        canvas: project.canvas ?? ({})
        canvasSize: qsTrId("editor.canvas.dimensions").arg(canvas.width ?? 0).arg(canvas.height ?? 0)
    }
}
