pragma ComponentBehavior: Bound
import QtQuick
import QtQuick.Controls
import QtQuick.Layouts
import "../components"

ColumnLayout {
    id: root
    required property var downloader
    required property AppTheme theme
    required property string symbolFont
    property string projectId
    readonly property bool ownRequest: downloader?.projectId === projectId
    readonly property bool busy: downloader?.busy ?? false
    readonly property bool audio: mode.currentIndex === 0
    readonly property var qualities: audio ? [0, 320, 256, 192, 128, 96] : [0, 2160, 1440, 1080, 720, 480, 360]
    spacing: 0

    SourcePanelHeader {
        theme: root.theme
        symbolFont: root.symbolFont
        title: qsTrId("media.source.link")
        currentText: ""
        options: []
    }
    ScrollView {
        id: scroll
        Layout.fillWidth: true
        Layout.fillHeight: true
        padding: 12
        clip: true
        contentWidth: availableWidth

        ColumnLayout {
            width: Math.min(scroll.availableWidth, 620)
            spacing: 12

            Label {
                text: qsTrId("media.link.url")
                color: root.theme.text
                font.weight: Font.DemiBold
            }
            AppTextField {
                id: address
                objectName: "linkAddress"
                Layout.fillWidth: true
                rightPadding: root.symbolFont ? 36 : 12
                placeholderText: qsTrId("media.link.example")
                Accessible.name: qsTrId("media.link.url")
                Accessible.description: sources.text
                inputMethodHints: Qt.ImhUrlCharactersOnly
                selectByMouse: true
                enabled: !root.busy
                Label {
                    anchors { right: parent.right; rightMargin: 12; verticalCenter: parent.verticalCenter }
                    visible: !!root.symbolFont
                    text: "link"
                    font.family: root.symbolFont
                    font.pixelSize: 18
                    color: root.theme.muted
                    Accessible.ignored: true
                }
            }
            Label {
                id: sources
                Layout.fillWidth: true
                text: qsTrId("media.link.sources")
                color: root.theme.muted
                font.pixelSize: 12
                wrapMode: Text.Wrap
            }
            GridLayout {
                Layout.fillWidth: true
                Layout.topMargin: 6
                columns: width < 360 ? 1 : 2
                columnSpacing: 12
                rowSpacing: 8
                ColumnLayout {
                    Layout.fillWidth: true
                    Layout.preferredWidth: 3
                    spacing: 4
                    Label { text: qsTrId("media.link.format"); color: root.theme.text; font.weight: Font.Medium }
                    AppComboBox {
                        id: mode
                        objectName: "linkFormat"
                        Layout.fillWidth: true
                        theme: root.theme
                        model: [qsTrId("media.link.audio"), qsTrId("media.link.video"), qsTrId("media.link.videoOnly")]
                        Accessible.name: qsTrId("media.link.format")
                        enabled: !root.busy
                    }
                }
                ColumnLayout {
                    Layout.fillWidth: true
                    Layout.preferredWidth: 2
                    spacing: 4
                    Label { text: qsTrId("media.link.quality"); color: root.theme.text; font.weight: Font.Medium }
                    AppComboBox {
                        id: quality
                        objectName: "linkQuality"
                        Layout.fillWidth: true
                        theme: root.theme
                        model: root.qualities.map(value => value === 0 ? qsTrId("media.link.defaultQuality")
                            : root.audio ? qsTrId("media.link.bitrate").arg(value) : qsTrId("media.link.height").arg(value))
                        Accessible.name: qsTrId("media.link.quality")
                        enabled: !root.busy
                    }
                }
            }
            LinkTimeRange {
                id: range
                Layout.fillWidth: true
                Layout.topMargin: 6
                theme: root.theme
                symbolFont: root.symbolFont
                audio: root.audio
                enabled: !root.busy
            }
            AppButton {
                objectName: "linkSubmit"
                Layout.fillWidth: true
                text: qsTrId("media.link.download")
                highlighted: true
                enabled: !!root.downloader && !root.busy && !!root.projectId && address.text.trim() !== ""
                onClicked: root.downloader.start(root.projectId, address.text, {
                    mode: ["audio", "video", "video_no_audio"][mode.currentIndex],
                    quality: root.qualities[quality.currentIndex] || 0,
                    start: range.start, end: range.end, precise: range.precise
                })
            }
            RowLayout {
                visible: root.busy && root.ownRequest
                Layout.fillWidth: true
                AppProgressBar {
                    Layout.fillWidth: true
                    indeterminate: (root.downloader?.progress ?? -1) < 0
                    value: root.downloader?.progress ?? 0
                    Accessible.name: qsTrId("media.link.downloading")
                }
                AppButton { objectName: "linkCancel"; text: qsTrId("common.cancel"); onClicked: root.downloader.cancel() }
            }
            Label {
                Layout.fillWidth: true
                visible: text !== ""
                text: root.ownRequest ? (root.downloader.error || root.downloader.status) : ""
                textFormat: Text.PlainText
                wrapMode: Text.WrapAnywhere
                color: root.ownRequest && root.downloader.error ? root.theme.error : root.theme.secondaryText
            }
        }
    }
}
