pragma ComponentBehavior: Bound
import QtQuick
import QtQuick.Controls
import QtQuick.Layouts
import "../components"

Rectangle {
    id: row
    required property var transfer
    required property var theme
    required property bool importing
    required property string symbolFont
    readonly property var sourceItem: transfer?.pendingVisual
    readonly property real fraction: transfer?.progress ?? -1
    readonly property bool measured: fraction >= 0 && !importing
    objectName: "pendingMediaRow"
    visible: Boolean(sourceItem?.provider)
    implicitHeight: 60
    radius: 8
    color: Qt.alpha(theme.bg, 0.5)
    border.color: theme.line

    RowLayout {
        anchors.fill: parent
        anchors.margins: 6
        spacing: 7
        Rectangle {
            Layout.preferredWidth: row.width >= 180 ? 62 : 38
            Layout.fillHeight: true
            color: row.theme.elevated
            Image {
                anchors.fill: parent
                source: row.sourceItem?.thumbnail || ""
                asynchronous: true
                sourceSize.width: 144
                fillMode: Image.PreserveAspectCrop
            }
        }
        ColumnLayout {
            Layout.fillWidth: true
            spacing: 3
            Label {
                Layout.fillWidth: true
                text: row.sourceItem?.title || row.sourceItem?.name || ""
                color: row.theme.text
                font.weight: Font.DemiBold
                elide: Text.ElideRight
            }
            Label {
                Layout.fillWidth: true
                text: row.importing ? qsTrId("editor.mediaBin.importing") : row.measured
                    ? qsTrId("media.source.downloadPercent").arg(Math.floor(100 * row.fraction)) : qsTrId("media.link.downloading")
                color: row.theme.secondaryText
                font.pixelSize: 12
                elide: Text.ElideRight
            }
            AppProgressBar {
                Layout.fillWidth: true
                objectName: "pendingMediaProgress"
                indeterminate: row.visible && !row.measured
                value: Math.max(0, row.fraction)
                Accessible.name: qsTrId("media.source.importing")
            }
        }
        AppToolButton {
            visible: !row.importing
            text: row.symbolFont ? "close" : "×"
            font.family: row.symbolFont || Qt.application.font.family
            Accessible.name: qsTrId("common.cancel")
            ToolTip.visible: hovered
            ToolTip.text: Accessible.name
            onClicked: row.transfer.cancel()
        }
    }
}
