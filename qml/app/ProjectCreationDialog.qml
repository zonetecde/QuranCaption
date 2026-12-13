pragma ComponentBehavior: Bound

import QtQuick
import "../components"
import QtQuick.Controls
import QtQuick.Layouts

AppDialog {
    id: creation
    required property var store
    required property var theme
    required property real windowWidth
    required property real windowHeight
    required property var workflows
    required property var frames
    required property var statuses
    property int frameIndex: 0
    readonly property string symbolFont: ApplicationWindow.window?.filledIcons ?? ""

    /** Opens the creation form with the default recitation workflow. */
    function begin() {
        projectTitle.clear()
        workflow.currentIndex = 0
        frameIndex = 0
        projectStatus.currentIndex = 0
        open()
    }

    objectName: "projectCreationDialog"
    anchors.centerIn: parent
    width: Math.min(700, creation.windowWidth - 24)
    modal: true
    title: qsTrId("project.new")
    onOpened: projectTitle.forceActiveFocus()

    Shortcut {
        sequences: ["Return", "Enter"]
        enabled: creation.opened && createButton.enabled
            && !workflow.popup.visible && !projectStatus.popup.visible
            && !formats.activeFocus
        onActivated: createButton.click()
    }

    horizontalPadding: width < 440 ? 16 : 32
    verticalPadding: windowHeight < 680 ? 16 : 28
    header: Pane {
        padding: creation.width < 440 ? 16 : 24
        background: Rectangle {
            radius: 16
            gradient: Gradient {
                orientation: Gradient.Horizontal
                GradientStop { position: 0; color: creation.theme.surface }
                GradientStop { position: 1; color: creation.theme.panel }
            }
            Rectangle { anchors.bottom: parent.bottom; width: parent.width; height: 1; color: creation.theme.line }
        }
        contentItem: RowLayout {
            spacing: 16
            Rectangle {
                implicitWidth: 48; implicitHeight: 48; radius: 24
                color: creation.theme.accent
                Label {
                    anchors.centerIn: parent
                    text: creation.symbolFont ? "add_circle" : "+"
                    font.family: creation.symbolFont || Qt.application.font.family
                    font.pixelSize: 22
                    color: creation.theme.accentText
                }
            }
            Label {
                Layout.fillWidth: true
                text: creation.title
                font.pixelSize: creation.width < 440 ? 20 : 24
                font.weight: Font.Bold
                wrapMode: Text.Wrap
            }
            AppButton {
                text: creation.symbolFont ? "close" : "×"
                font.family: creation.symbolFont || Qt.application.font.family
                font.pixelSize: 18
                horizontalPadding: 8
                implicitWidth: 40
                flat: true
                Accessible.name: qsTrId("common.cancel")
                onClicked: creation.reject()
            }
        }
    }

    contentItem: ScrollView {
        clip: true
        implicitHeight: Math.min(form.implicitHeight, Math.max(72, creation.windowHeight - creation.header.height
            - creation.footer.height - creation.verticalPadding * 2 - 32))
        contentWidth: availableWidth

        ColumnLayout {
            id: form
            width: parent.width
            spacing: 8

            component FieldLabel: Label {
                id: field
                required property string symbol
                leftPadding: creation.symbolFont ? 30 : 0
                font.pixelSize: 14
                font.weight: Font.DemiBold
                Label {
                    visible: Boolean(creation.symbolFont)
                    anchors.verticalCenter: parent.verticalCenter
                    text: field.symbol
                    font.family: creation.symbolFont
                    font.pixelSize: 21
                    color: creation.theme.accent
                    Accessible.ignored: true
                }
            }
            FieldLabel { symbol: "edit"; text: qsTrId("project.field.name") }
            AppTextField {
                id: projectTitle
                objectName: "projectTitleInput"
                Accessible.name: qsTrId("project.field.name")
                Layout.fillWidth: true
                Layout.minimumHeight: 42
            }

            FieldLabel { Layout.topMargin: 16; symbol: "folder_special"; text: qsTrId("project.field.workflow") }
            AppComboBox {
                theme: creation.theme
                id: workflow
                objectName: "projectWorkflowCombo"
                Accessible.name: qsTrId("project.field.workflow")
                Layout.fillWidth: true
                Layout.minimumHeight: 38
                model: creation.workflows
                textRole: "label"
                valueRole: "value"
                onActivated: creation.frameIndex = currentValue === "recitation" ? 0 : 1
            }

            FieldLabel { Layout.topMargin: 16; symbol: "screen_rotation"; text: qsTrId("project.field.format") }
            RowLayout {
                id: formats
                Layout.fillWidth: true
                spacing: 8
                Repeater {
                    model: creation.frames
                    AppButton {
                        id: format
                        required property int index
                        required property var modelData
                        Layout.fillWidth: true
                        Layout.preferredWidth: 1
                        implicitHeight: 80
                        horizontalPadding: 2
                        text: modelData.label
                        checked: creation.frameIndex === index
                        Accessible.role: Accessible.RadioButton
                        Accessible.name: qsTrId("project.field.format") + " · " + text
                        onClicked: creation.frameIndex = index
                        background: Rectangle {
                            radius: 8
                            color: format.checked || format.hovered ? creation.theme.surface : creation.theme.bg
                            border.color: format.checked || format.visualFocus ? creation.theme.accent : creation.theme.line
                        }
                        contentItem: ColumnLayout {
                            spacing: 4
                            Label {
                                visible: Boolean(creation.symbolFont)
                                Layout.alignment: Qt.AlignHCenter
                                text: ["stay_current_portrait", "stay_current_landscape", "crop_square"][format.index]
                                font.family: creation.symbolFont
                                font.pixelSize: 22
                                color: format.checked ? creation.theme.accent : creation.theme.secondaryText
                                Accessible.ignored: true
                            }
                            Label {
                                Layout.fillWidth: true
                                horizontalAlignment: Text.AlignHCenter
                                text: format.text.replace(" · ", "\n")
                                font.pixelSize: creation.width < 420 ? 11 : 12
                                color: format.checked ? creation.theme.accent : creation.theme.secondaryText
                            }
                        }
                    }
                }
            }

            FieldLabel { Layout.topMargin: 16; symbol: "flag"; text: qsTrId("project.field.status") }
            AppComboBox {
                theme: creation.theme
                id: projectStatus
                objectName: "projectStatusCombo"
                Accessible.name: qsTrId("project.field.status")
                Layout.fillWidth: true
                Layout.minimumHeight: 38
                model: creation.statuses
                textRole: "label"
                valueRole: "value"
            }

        }
    }

    footer: DialogButtonBox {
        alignment: Qt.AlignRight
        spacing: 12
        horizontalPadding: creation.horizontalPadding
        verticalPadding: creation.windowHeight < 680 ? 12 : 24
        background: Rectangle {
            radius: 12
            color: creation.theme.bg
            border.color: creation.theme.line
        }
        AppButton {
            objectName: "cancelProjectButton"
            horizontalPadding: creation.width < 440 ? 12 : 24
            implicitHeight: 46
            text: qsTrId("common.cancel")
            DialogButtonBox.buttonRole: DialogButtonBox.RejectRole
            onClicked: creation.reject()
        }
        ProjectPrimaryButton {
            theme: creation.theme
            id: createButton
            objectName: "createProjectButton"
            highlighted: true
            symbol: "add"
            horizontalPadding: creation.width < 440 ? 12 : 32
            implicitHeight: 46
            text: qsTrId("project.create")
            enabled: projectTitle.text.trim().length > 0
            onClicked: {
                if (creation.store.createProject(projectTitle.text, workflow.currentValue,
                        creation.frames[creation.frameIndex].value, projectStatus.currentValue))
                    creation.accept()
            }
        }
    }
}
