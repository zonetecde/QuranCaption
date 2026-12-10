pragma ComponentBehavior: Bound

import QtQuick
import QtQuick.Controls
import "../components"
import QtQuick.Layouts

ColumnLayout {
    id: projects
    required property var store
    required property var theme
    required property bool compact
    required property var statuses
    required property var workflows
    required property Action newProjectAction

    readonly property var matchingProjects: {
        const query = search.text.trim().toLocaleLowerCase()
        const status = statusFilter.currentValue
        return Array.from(store.projects).filter(project => (status === "all" || project.projectStatus === status)
            && project.title.toLocaleLowerCase().includes(query))
    }

    /** Looks up a localized label for a stored value. */
    function labelFor(options, key) {
        const option = options.find(item => item.value === key)
        return option ? option.label : key
    }

    anchors.fill: parent
    anchors.margins: projects.compact ? 16 : 32
    spacing: 16

    RowLayout {
        Layout.fillWidth: true
        Label {
            text: qsTrId("project.library.title")
            font.pixelSize: projects.compact ? 23 : 32
            font.weight: Font.DemiBold
            Layout.fillWidth: true
        }
        ProjectPrimaryButton {
            theme: projects.theme
            objectName: "newProjectButton"
            action: projects.newProjectAction
            Layout.minimumHeight: 42
        }
    }

    GridLayout {
        columns: projects.compact ? 1 : 2
        columnSpacing: 12
        rowSpacing: 8
        Layout.fillWidth: true

        TextField {
            id: search
            placeholderText: qsTrId("project.library.search")
            Accessible.name: placeholderText
            Layout.fillWidth: true
            Layout.maximumWidth: projects.compact ? 10000 : 400
            Layout.minimumHeight: 39
        }

        ProjectComboBox {
            theme: projects.theme
            id: statusFilter
            objectName: "projectStatusFilter"
            textRole: "label"
            valueRole: "value"
            model: [{ label: qsTrId("project.status.all"), value: "all" }].concat(projects.statuses)
            Accessible.name: qsTrId("project.status.filter")
            Layout.minimumHeight: 39
            Layout.fillWidth: projects.compact
        }
    }

    GridView {
        id: library
        objectName: "projectsView"
        Layout.fillWidth: true
        Layout.fillHeight: true
        clip: true
        cellWidth: Math.floor(width / Math.max(1, Math.floor(width / 305)))
        cellHeight: 116
        model: projects.matchingProjects
        ScrollBar.vertical: ScrollBar { }

        delegate: AppItemDelegate {
            theme: projects.theme
            id: card
            required property var modelData
            objectName: "projectCard-" + modelData.id
            width: library.cellWidth - 10
            height: library.cellHeight - 10
            padding: 14
            Accessible.name: modelData.title
            onClicked: projects.store.openProject(modelData.id)

            background: Rectangle {
                color: card.hovered || card.activeFocus ? projects.theme.elevated : projects.theme.surface
                border.color: card.activeFocus ? projects.theme.accent : projects.theme.line
                radius: 5
            }

            contentItem: ColumnLayout {
                spacing: 5
                Label {
                    text: card.modelData.title
                    font.pixelSize: 17
                    font.weight: Font.DemiBold
                    elide: Text.ElideRight
                    Layout.fillWidth: true
                }
                Label {
                    text: projects.labelFor(projects.workflows, card.modelData.initialWorkflow)
                    color: projects.theme.secondaryText
                    elide: Text.ElideRight
                    Layout.fillWidth: true
                }
                Label {
                    text: projects.labelFor(projects.statuses, card.modelData.projectStatus)
                    color: projects.theme.accent
                }
            }
        }

        Label {
            anchors.centerIn: parent
            width: Math.min(parent.width, 360)
            visible: library.count === 0
            text: projects.store.projects.length === 0 ? qsTrId("project.library.empty")
                : qsTrId("project.library.noMatches")
            color: projects.theme.muted
            font.pixelSize: 15
            horizontalAlignment: Text.AlignHCenter
            wrapMode: Text.Wrap
        }
    }
}
