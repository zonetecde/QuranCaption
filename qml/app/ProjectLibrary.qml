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
    readonly property string symbolFont: ApplicationWindow.window?.menuBar?.symbolFont ?? ""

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
    anchors.leftMargin: parent && parent.width >= 1280 ? 48 : anchors.margins
    anchors.rightMargin: anchors.leftMargin
    spacing: projects.compact ? 16 : 24

    RowLayout {
        Layout.fillWidth: true
        Label {
            text: qsTrId("project.library.title")
            font.pixelSize: projects.compact ? 24 : 36
            font.weight: Font.Bold
            Layout.fillWidth: true
        }
        ProjectPrimaryButton {
            theme: projects.theme
            objectName: "newProjectButton"
            action: projects.newProjectAction
            symbol: "add_circle"
            font.pixelSize: projects.compact ? 14 : 16
            Layout.minimumHeight: 48
            horizontalPadding: projects.compact ? 12 : 24
        }
    }

    GridLayout {
        columns: projects.compact ? 1 : 2
        columnSpacing: 12
        rowSpacing: 8
        Layout.fillWidth: true

        AppTextField {
            id: search
            leftPadding: projects.symbolFont ? 44 : 12
            placeholderText: qsTrId("project.library.search")
            Accessible.name: placeholderText
            Layout.fillWidth: true
            Layout.maximumWidth: projects.compact ? 10000 : 400
            Layout.minimumHeight: 39
            Label {
                anchors.verticalCenter: parent.verticalCenter
                x: 12
                visible: Boolean(projects.symbolFont)
                text: "search"
                font.family: projects.symbolFont
                font.pixelSize: 22
                color: projects.theme.secondaryText
                Accessible.ignored: true
            }
        }

        AppComboBox {
            theme: projects.theme
            id: statusFilter
            objectName: "projectStatusFilter"
            textRole: "label"
            valueRole: "value"
            model: [{ label: qsTrId("project.status.all"), value: "all" }].concat(projects.statuses)
            Accessible.name: qsTrId("project.status.filter")
            Layout.minimumHeight: 39
            Layout.minimumWidth: 160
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
        cellHeight: 292
        model: projects.matchingProjects
        ScrollBar.vertical: AppScrollBar { }

        delegate: AppItemDelegate {
            theme: projects.theme
            id: card
            required property var modelData
            objectName: "projectCard-" + modelData.id
            width: library.cellWidth - 20
            height: library.cellHeight - 20
            padding: 0
            clip: true
            readonly property int duration: Math.floor(Array.from(modelData.clips ?? [])
                .reduce((end, clip) => Math.max(end, clip.outUs), 0) / 1000000)
            Accessible.name: modelData.title
            onClicked: projects.store.openProject(modelData.id)

            background: Rectangle {
                color: card.hovered ? projects.theme.surface : projects.theme.panel
                radius: 12
            }

            contentItem: Column {
                Image {
                    width: parent.width
                    height: 160
                    // Like V3, keep the same landscape for each project across sessions.
                    readonly property int cover: (parseInt(String(card.modelData.id).slice(0, 8), 16) || 0) % 11 + 1
                    source: ApplicationWindow.window?.uiAssets
                        ? ApplicationWindow.window.uiAssets + "thumbnails/" + cover + ".jpg" : ""
                    asynchronous: true
                    sourceSize.width: 640
                    fillMode: Image.PreserveAspectCrop
                    clip: true
                    Rectangle {
                        anchors.fill: parent
                        gradient: Gradient {
                            GradientStop { position: 0; color: Qt.alpha(projects.theme.shadow, 0.1) }
                            GradientStop { position: 0.5; color: Qt.alpha(projects.theme.shadow, 0.2) }
                            GradientStop { position: 1; color: Qt.alpha(projects.theme.shadow, 0.75) }
                        }
                    }
                    Label {
                        anchors.right: parent.right
                        anchors.top: parent.top
                        anchors.margins: 12
                        padding: 8
                        font.pixelSize: 11
                        font.weight: Font.Bold
                        text: projects.labelFor(projects.workflows, card.modelData.initialWorkflow)
                        background: Rectangle { radius: 16; color: Qt.alpha(projects.theme.shadow, 0.5) }
                    }
                    Label {
                        anchors.left: parent.left
                        anchors.bottom: parent.bottom
                        anchors.margins: 8
                        font.pixelSize: 12
                        font.weight: Font.Bold
                        text: String(Math.floor(card.duration / 60)).padStart(2, "0") + ":"
                            + String(card.duration % 60).padStart(2, "0")
                    }
                }
                RowLayout {
                    x: 16
                    width: parent.width - 32
                    height: 55
                    spacing: 8
                    Label {
                        text: card.modelData.title
                        font.pixelSize: 18
                        font.weight: Font.DemiBold
                        color: projects.theme.accent
                        elide: Text.ElideRight
                        Layout.fillWidth: true
                    }
                    Rectangle {
                        implicitWidth: 12; implicitHeight: 12; radius: 6
                        color: projects.statuses.find(item => item.value === card.modelData.projectStatus)?.color ?? projects.theme.muted
                    }
                    Label {
                        text: projects.labelFor(projects.statuses, card.modelData.projectStatus)
                        color: projects.theme.secondaryText
                        font.pixelSize: 12
                    }
                }
                Rectangle { width: parent.width; height: 1; color: projects.theme.line }
                RowLayout {
                    x: 16
                    width: parent.width - 32
                    height: 56
                    Label {
                        Layout.fillWidth: true
                        text: card.modelData.canvas ? card.modelData.canvas.width + " × " + card.modelData.canvas.height : ""
                        font.pixelSize: 12
                        color: projects.theme.secondaryText
                    }
                    Label {
                        text: projects.symbolFont ? "arrow_forward" : "→"
                        font.family: projects.symbolFont
                        font.pixelSize: 20
                        color: projects.theme.accentText
                        padding: 6
                        leftPadding: 16
                        rightPadding: 16
                        background: Rectangle { color: projects.theme.accent; radius: 6 }
                        Accessible.ignored: true
                    }
                }
            }
            // Mask the image corners without a shader on the software renderer.
            Rectangle {
                z: 1
                anchors.fill: parent
                anchors.margins: -12
                radius: 24
                color: "transparent"
                border.width: 12
                border.color: projects.theme.bg
            }
            Rectangle {
                z: 2
                anchors.fill: parent
                radius: 12
                color: "transparent"
                border.color: card.hovered || card.visualFocus ? projects.theme.accent : projects.theme.line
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
