pragma ComponentBehavior: Bound
import QtQuick
import QtQuick.Controls
import QtQuick.Layouts
import "../components"

AppDialog {
    id: dialog
    required property var transfer
    required property var theme
    readonly property var batch: transfer?.review ?? ({})
    visible: Boolean(batch.count)
    modal: true
    padding: 16
    parent: Overlay.overlay
    anchors.centerIn: parent
    width: Math.min(440, (parent?.width ?? 460) - 24)
    title: qsTrId("media.source.review")
    onRejected: transfer?.cancel()
    background: Rectangle { radius: 12; color: dialog.theme.panel; border.color: dialog.theme.line }
    contentItem: ColumnLayout {
        spacing: 12
        Label {
            Layout.fillWidth: true
            wrapMode: Text.Wrap
            color: dialog.theme.secondaryText
            text: qsTrId("media.source.reviewCount").arg(dialog.batch.count ?? 0)
                .arg(((dialog.batch.atUs ?? 0) / 1000000).toFixed(2))
        }
        Label { Layout.fillWidth: true; text: dialog.batch.first ?? ""; wrapMode: Text.Wrap }
        Label { Layout.fillWidth: true; visible: dialog.batch.count > 1; text: dialog.batch.last ?? ""; wrapMode: Text.Wrap }
        Label {
            visible: Boolean(dialog.batch.conflicts)
            Layout.fillWidth: true
            wrapMode: Text.Wrap
            color: dialog.theme.subtitleStart
            text: qsTrId("media.source.conflicts").arg(dialog.batch.conflicts ?? 0)
        }
        RowLayout {
            Layout.alignment: Qt.AlignRight
            AppButton { text: qsTrId("common.cancel"); onClicked: dialog.transfer.cancel() }
            AppButton {
                text: dialog.batch.conflicts ? qsTrId("media.source.replace") : qsTrId("media.source.add")
                highlighted: true
                onClicked: dialog.transfer.confirm()
            }
        }
    }
}
