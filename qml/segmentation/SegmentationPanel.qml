pragma ComponentBehavior: Bound

import QtQuick
import QtQuick.Controls
import QtQuick.Layouts
import "../app"
import "../components"

Page {
    id: panel
    required property var job
    required property var theme
    required property string symbolFont
    required property string quranFont
    readonly property bool local: Boolean(job?.localAvailable) && device.checked
    readonly property bool busy: job?.stage === "mixing" || job?.stage === "aligning"
    readonly property bool reviewing: job?.stage === "review"
    readonly property bool conflicts: reviewing && job.conflictCount > 0
    signal errorRequested(string message)

    onReviewingChanged: if (!reviewing) replace.checked = false
    signal applied()
    signal dismissed()
    implicitWidth: 540
    padding: width < 360 ? 8 : 14
    horizontalPadding: width < 400 ? padding : Math.min(48, Math.round(width * 0.045))
    background: Item {}
    Connections {
        target: panel.job ?? null
        /** Presents job failures through the shared application toast. */
        function onChanged() {
            if (panel.job.stage === "error" && panel.visible)
                panel.errorRequested(panel.job.message)
        }
    }

    ButtonGroup { id: providers }
    contentItem: ScrollView {
        id: scroll
        contentWidth: availableWidth
        implicitHeight: body.implicitHeight
        clip: true
        ColumnLayout {
            id: body
            width: scroll.availableWidth
            spacing: 12
            GridLayout {
                Layout.fillWidth: true
                visible: !panel.reviewing
                enabled: !panel.busy
                columns: body.width < 380 ? 1 : 2
                columnSpacing: 12
                rowSpacing: 8
                AlignmentProviderChoice {
                    id: cloud
                    checked: true
                    group: providers
                    engine: qsTrId("segmentation.cloudEngine")
                    label: qsTrId("segmentation.cloud")
                    notice: qsTrId("segmentation.cloudNotice")
                    credit: qsTrId("segmentation.cloudCredit")
                    infoName: "cloudInfo"
                    symbolFont: panel.symbolFont
                    theme: panel.theme
                }
                AlignmentProviderChoice {
                    id: device
                    visible: Boolean(panel.job?.localAvailable)
                    group: providers
                    engine: qsTrId("segmentation.localEngine")
                    label: qsTrId("segmentation.local")
                    notice: qsTrId("segmentation.localNotice")
                    credit: Qt.platform.os === "android" ? qsTrId("segmentation.androidCredit") : qsTrId("segmentation.localCredit")
                    infoName: "localInfo"
                    symbolFont: panel.symbolFont
                    theme: panel.theme
                }
            }
            Label {
                Layout.fillWidth: true
                visible: !panel.reviewing
                color: panel.theme.muted
                font.pixelSize: 14
                wrapMode: Text.Wrap
                text: panel.local ? device.notice : cloud.notice
            }
            AlignmentSettingsPanel {
                id: settings
                job: panel.job
                symbolFont: panel.symbolFont
                Layout.topMargin: settings.spacing - body.spacing
                Layout.fillWidth: true
                visible: !panel.reviewing && !panel.busy
                local: panel.local
                theme: panel.theme
            }
            AppProgressBar { Layout.fillWidth: true; indeterminate: true; visible: panel.busy }
            Label {
                Layout.fillWidth: true
                visible: panel.busy || panel.reviewing
                padding: 12
                color: panel.theme.text
                font.pixelSize: 14
                font.weight: Font.Medium
                background: Rectangle {
                    radius: 8
                    color: panel.theme.surface
                    border.color: panel.theme.line
                }
                wrapMode: Text.Wrap
                text: !panel.reviewing ? panel.job?.message ?? ""
                    : panel.conflicts ? qsTrId("segmentation.review", panel.job.preview.length)
                    : qsTrId("segmentation.detected", panel.job.preview.length)
            }
            AlignmentCueList {
                quranFont: panel.quranFont
                theme: panel.theme
                model: panel.job?.preview ?? []
                visible: panel.reviewing
            }
            AppCheckBox {
                id: replace
                Layout.fillWidth: true
                visible: panel.conflicts
                text: qsTrId("segmentation.replace").arg(panel.job?.conflictCount ?? 0)
            }
        }
    }
    footer: RowLayout {
        spacing: 8
        Item { Layout.fillWidth: true; visible: panel.width >= 400 }
        AppButton {
            Layout.fillWidth: panel.width < 400
            Layout.leftMargin: panel.width < 400 ? panel.leftPadding : 0
            Layout.bottomMargin: 14
            text: panel.busy ? qsTrId("segmentation.stop") : qsTrId("common.cancel")
            onClicked: { panel.job?.cancel(); panel.dismissed() }
        }
        ProjectPrimaryButton {
            objectName: "alignmentSubmit"
            Layout.fillWidth: panel.width < 400
            Layout.rightMargin: panel.rightPadding
            Layout.bottomMargin: 14
            theme: panel.theme
            enabled: Boolean(panel.job) && !panel.busy && (!replace.visible || replace.checked)
            text: panel.reviewing ? qsTrId("segmentation.apply")
                : panel.local ? qsTrId("segmentation.startLocal") : qsTrId("segmentation.startCloud")
            onClicked: {
                if (panel.reviewing) {
                    if (panel.job.apply(replace.visible && replace.checked))
                        panel.applied()
                } else {
                    panel.job.start(panel.local, settings.options)
                }
            }
        }
    }
}
