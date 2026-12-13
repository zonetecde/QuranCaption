pragma ComponentBehavior: Bound

import QtQuick
import QtQuick.Controls
import QtQuick.Layouts
import "../app"
import "../segmentation"

SubtitleWorkspace {
    id: modes
    required property var editor
    theme: editor.theme
    store: editor.store
    project: editor.project
    positionUs: editor.preview.positionUs
    showTranslation: editor.reading.showTranslation
    showTransliteration: editor.reading.showTransliteration
    quranFont: editor.quranFont
    manual: editor.manualSegmentation
    tabHeight: recitation ? tabs.height + 8 : 0
    property bool configuring: false
    property bool formLoaded: false
    onProjectIdChanged: { configuring = false; formLoaded = false }

    TabBar {
        id: tabs
        visible: modes.recitation
        anchors.top: parent.top
        anchors.left: parent.left
        anchors.right: parent.right
        anchors.margins: 6
        spacing: 3
        padding: 3
        currentIndex: modes.editor.manualSegmentation ? 1 : 0
        background: Rectangle { radius: 8; color: modes.theme.bg; border.color: modes.theme.line }

        component ModeTab: TabButton {
            id: tab
            required property string mode
            objectName: mode + "SegmentationTab"
            width: (tabs.availableWidth - tabs.spacing) / 2
            implicitHeight: modes.editor.mobile ? 42 : 34
            onClicked: if (modes.manual !== (mode === "manual")) modes.store.setSegmentationMode(mode)
            contentItem: Label {
                text: tab.text
                font.pixelSize: 14
                font.weight: tab.checked ? Font.DemiBold : Font.Normal
                horizontalAlignment: Text.AlignHCenter
                verticalAlignment: Text.AlignVCenter
                color: tab.checked ? modes.theme.accent : modes.theme.secondaryText
                elide: Text.ElideRight
            }
            background: Rectangle {
                radius: 6
                color: tab.checked ? Qt.tint(modes.theme.panel, Qt.alpha(modes.theme.accent, 0.1))
                    : tab.hovered ? modes.theme.surface : "transparent"
                border.width: tab.visualFocus ? 2 : 1
                border.color: tab.visualFocus || tab.checked ? modes.theme.accent : "transparent"
            }
        }
        ModeTab { mode: "ai"; text: qsTrId("segmentation.title") }
        ModeTab { mode: "manual"; text: qsTrId("segmentation.manual") }
    }

    Item {
        anchors.top: tabs.bottom
        anchors.bottom: parent.bottom
        anchors.left: parent.left
        anchors.right: parent.right
        anchors.margins: 6
        visible: !modes.editor.manualSegmentation
        clip: true

        ColumnLayout {
            anchors.centerIn: parent
            width: parent.width
            spacing: 8
            visible: !modes.configuring
            Rectangle {
                Layout.alignment: Qt.AlignHCenter
                visible: parent.parent.height >= 128 && modes.editor.symbolFont.length > 0
                implicitWidth: 38
                implicitHeight: 38
                radius: 11
                color: Qt.tint(modes.theme.panel, Qt.alpha(modes.theme.accent, 0.15))
                Label {
                    anchors.centerIn: parent
                    text: "auto_awesome"
                    font.family: modes.editor.symbolFont
                    font.pixelSize: 22
                    color: modes.theme.accent
                }
            }
            Label {
                Layout.fillWidth: true
                horizontalAlignment: Text.AlignHCenter
                wrapMode: Text.Wrap
                text: qsTrId("segmentation.add")
                font.pixelSize: modes.theme.headingSize
                font.weight: Font.DemiBold
                color: modes.theme.text
            }
            ProjectPrimaryButton {
                objectName: "segmentationNext"
                Layout.alignment: Qt.AlignHCenter
                theme: modes.theme
                text: qsTrId("segmentation.reviewNext")
                onClicked: { modes.formLoaded = true; modes.configuring = true }
            }
        }
        Loader {
            anchors.fill: parent
            active: modes.formLoaded
            visible: modes.configuring
            sourceComponent: SegmentationPanel {
                job: modes.editor.segmentation
                theme: modes.theme
                symbolFont: modes.editor.symbolFont
                quranFont: modes.editor.quranFont
                onErrorRequested: message => modes.editor.errorRequested(message)
                onDismissed: modes.configuring = false
                onApplied: modes.configuring = false
            }
        }
    }
}
