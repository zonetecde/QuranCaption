pragma ComponentBehavior: Bound

import QtQuick
import "../components"
import QtQuick.Controls
import QtQuick.Layouts

Dialog {
    id: creation
    required property var store
    required property var theme
    required property real windowWidth
    required property real windowHeight
    required property var workflows
    required property var frames
    required property var statuses

    /** Opens the creation form with the default recitation workflow. */
    function begin() {
        projectTitle.clear()
        workflow.currentIndex = 0
        frame.currentIndex = 0
        projectStatus.currentIndex = 0
        open()
    }

    objectName: "projectCreationDialog"
    anchors.centerIn: parent
    width: Math.min(480, creation.windowWidth - 24)
    modal: true
    title: qsTrId("project.new")
    onOpened: projectTitle.forceActiveFocus()

    Shortcut {
        sequences: ["Return", "Enter"]
        enabled: creation.opened && createButton.enabled
            && !workflow.popup.visible && !frame.popup.visible && !projectStatus.popup.visible
        onActivated: createButton.click()
    }

    contentItem: ScrollView {
        clip: true
        implicitHeight: Math.min(form.implicitHeight, creation.windowHeight - 135)
        contentWidth: availableWidth

        ColumnLayout {
            id: form
            width: parent.width
            spacing: 7

            Label { text: qsTrId("project.field.name") }
            TextField {
                id: projectTitle
                objectName: "projectTitleInput"
                Accessible.name: qsTrId("project.field.name")
                Layout.fillWidth: true
                Layout.minimumHeight: 38
            }

            Label { text: qsTrId("project.field.workflow") }
            ProjectComboBox {
                theme: creation.theme
                id: workflow
                objectName: "projectWorkflowCombo"
                Accessible.name: qsTrId("project.field.workflow")
                Layout.fillWidth: true
                Layout.minimumHeight: 38
                model: creation.workflows
                textRole: "label"
                valueRole: "value"
                onActivated: frame.currentIndex = currentValue === "recitation" ? 0 : 1
            }

            Label { text: qsTrId("project.field.format") }
            ProjectComboBox {
                theme: creation.theme
                id: frame
                objectName: "projectFormatCombo"
                Accessible.name: qsTrId("project.field.format")
                Layout.fillWidth: true
                Layout.minimumHeight: 38
                model: creation.frames
                textRole: "label"
                valueRole: "value"
            }

            Label { text: qsTrId("project.field.status") }
            ProjectComboBox {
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
        AppButton {
            objectName: "cancelProjectButton"
            text: qsTrId("common.cancel")
            DialogButtonBox.buttonRole: DialogButtonBox.RejectRole
            onClicked: creation.reject()
        }
        ProjectPrimaryButton {
            theme: creation.theme
            id: createButton
            objectName: "createProjectButton"
            text: qsTrId("project.create")
            enabled: projectTitle.text.trim().length > 0
            onClicked: {
                if (creation.store.createProject(projectTitle.text, workflow.currentValue,
                        frame.currentValue, projectStatus.currentValue))
                    creation.accept()
            }
        }
    }
}
