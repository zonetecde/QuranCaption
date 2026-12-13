pragma ComponentBehavior: Bound
import QtQuick
import QtQuick.Controls
import QtQuick.Layouts
import "../components"

Popup {
    id: root
    required property var theme
    required property var sourceItem
    signal importRequested(var source)
    property bool previewFailed: false
    readonly property string providerName: qsTrId("visual." + (sourceItem?.provider ?? "pinterest"))
    parent: Overlay.overlay
    anchors.centerIn: parent
    width: Math.min(460, (parent?.width ?? 480) - 24)
    height: Math.min(520, (parent?.height ?? 540) - 24)
    modal: true
    focus: true
    padding: 16
    onClosed: previewFailed = false
    background: Rectangle { color: root.theme.panel; border.color: root.theme.line; radius: root.theme.panelRadius }
    contentItem: ColumnLayout {
        spacing: 12
        Rectangle {
            Layout.fillWidth: true
            Layout.fillHeight: true
            radius: 8
            color: "black"
            Image {
                anchors.fill: parent
                source: root.visible ? root.sourceItem?.previewImage || root.sourceItem?.thumbnail || "" : ""
                fillMode: Image.PreserveAspectFit
                asynchronous: true
            }
            VisualVideoPreview {
                objectName: "visualDetailPreview"
                anchors.fill: parent
                theme: root.theme
                requested: root.visible && root.sourceItem?.type === "video" && !root.previewFailed
                videoUrl: root.sourceItem?.previewVideo || root.sourceItem?.url || ""
                onFailed: root.previewFailed = true
            }
        }
        Label {
            Layout.fillWidth: true
            visible: root.previewFailed
            color: root.theme.error
            text: qsTrId("visual.previewError")
            wrapMode: Text.Wrap
        }
        RowLayout {
            Layout.fillWidth: true
            spacing: 8
            ColumnLayout {
                Layout.fillWidth: true
                spacing: 2
                Label {
                    Layout.fillWidth: true
                    color: root.theme.text
                    text: root.sourceItem?.title || root.providerName
                    textFormat: Text.PlainText
                    elide: Text.ElideRight
                    font.weight: Font.DemiBold
                }
                Label {
                    Layout.fillWidth: true
                    color: root.theme.secondaryText
                    textFormat: Text.PlainText
                    text: [root.sourceItem?.author, root.providerName, root.sourceItem?.width > 0 && root.sourceItem?.height > 0
                        ? qsTrId("visual.dimensions").arg(root.sourceItem.width).arg(root.sourceItem.height) : ""].filter(Boolean).join(" · ")
                    wrapMode: Text.Wrap
                }
            }
            AppButton {
                objectName: "visualSourceLink"
                visible: !!root.sourceItem?.pageUrl
                flat: true
                horizontalPadding: 2
                font.underline: true
                palette.buttonText: root.theme.accent
                Accessible.role: Accessible.Link
                text: qsTrId("visual.openOn").arg(root.providerName)
                onClicked: Qt.openUrlExternally(root.sourceItem.pageUrl)
                HoverHandler { cursorShape: Qt.PointingHandCursor }
            }
        }
        Label {
            Layout.fillWidth: true
            visible: root.sourceItem?.provider === "pinterest"
            wrapMode: Text.Wrap
            color: root.theme.muted
            text: qsTrId("visual.rights")
        }
        RowLayout {
            Layout.fillWidth: true
            AppButton { text: qsTrId("common.cancel"); onClicked: root.close() }
            AppButton {
                Layout.fillWidth: true
                highlighted: true
                text: qsTrId("visual.add")
                onClicked: root.importRequested(root.sourceItem)
            }
        }
    }
}
