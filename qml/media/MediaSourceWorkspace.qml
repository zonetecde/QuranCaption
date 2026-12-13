pragma ComponentBehavior: Bound
import QtQuick
import QtQuick.Controls
import QtQuick.Layouts
import "../components"

EditorPanel {
    id: space
    objectName: "mediaSourceWorkspace"
    required property var editor
    required property MediaDragController mediaDrag
    required property Item shortcutsPane
    readonly property var services: editor.mediaSources
    readonly property var transfer: services?.transfer ?? null
    property int section: 0
    readonly property var sections: [
        [qsTrId("media.source.visual"), "collections"],
        [qsTrId("media.source.recitations"), "graphic_eq"],
        [qsTrId("media.source.link"), "link"]
    ]
    theme: editor.theme

    ColumnLayout {
        parent: space.shortcutsPane ?? space
        anchors.fill: parent
        anchors.margins: 12
        visible: space.shortcutsPane !== null
        spacing: 8
        Label {
            text: qsTrId("media.source.title")
            color: space.theme.text
            font.pixelSize: 18
            font.weight: Font.DemiBold
            Layout.bottomMargin: 5
        }
        Repeater {
            model: space.services?.link ? 3 : 2
            AppButton {
                id: choice
                required property int index
                Layout.fillWidth: true
                Accessible.name: space.sections[index][0]
                flat: index !== space.section
                background: Rectangle {
                    radius: 8
                    color: choice.index === space.section ? Qt.alpha(space.theme.accent, 0.1)
                        : choice.hovered ? space.theme.surface : "transparent"
                    border.color: choice.visualFocus ? space.theme.accent : choice.index === space.section
                        ? Qt.alpha(space.theme.accent, 0.6) : space.theme.line
                }
                onClicked: space.section = index
                contentItem: RowLayout {
                    spacing: 8
                    Label {
                        visible: space.editor.symbolFont.length > 0
                        font.family: space.editor.symbolFont
                        font.pixelSize: 20
                        color: choice.index === space.section ? space.theme.accent : space.theme.secondaryText
                        text: space.sections[choice.index][1]
                    }
                    Label {
                        Layout.fillWidth: true
                        text: space.sections[choice.index][0]
                        color: choice.index === space.section ? space.theme.accent : space.theme.text
                        elide: Text.ElideRight
                    }
                }
            }
        }
        Item { Layout.fillHeight: true }
    }
    ColumnLayout {
        anchors.fill: parent
        anchors.margins: 12
        anchors.topMargin: space.shortcutsPane ? 1 : 8
        spacing: 8
        AppComboBox {
            visible: !space.shortcutsPane
            Layout.fillWidth: true
            theme: space.theme
            Accessible.name: qsTrId("media.source.title")
            model: space.sections.slice(0, space.services?.link ? 3 : 2).map(s => s[0])
            currentIndex: space.section
            onActivated: index => space.section = index
        }
        StackLayout {
            Layout.fillWidth: true
            Layout.fillHeight: true
            currentIndex: space.section
            Loader {
                active: Boolean(space.services?.visual) && (space.visible && space.section === 0 || initialized)
                property bool initialized: false
                onLoaded: initialized = true
                sourceComponent: VisualLibraryPanel {
                    theme: space.theme
                    library: space.services.visual
                    canvas: space.editor.canvas
                    filters: space.editor.store.currentProject?.mediaFilters ?? ({})
                    onFilterChanged: (key, value) => space.transfer.setFilter(key, value)
                    onImportRequested: source => space.transfer.acquire(source, -1)
                    onSourceDragged: (source, point) => space.mediaDrag.update(source, point, space.transfer)
                    onSourceDropped: (source, point) => space.mediaDrag.drop(source, point, space.transfer)
                    onSourceDragCanceled: space.mediaDrag.cancel()
                    onPreferencesRequested: provider => space.editor.preferencesRequested(provider)
                }
            }
            Loader {
                active: Boolean(space.services?.recitations) && (space.visible && space.section === 1 || initialized)
                property bool initialized: false
                onLoaded: initialized = true
                sourceComponent: RecitationPanel {
                    theme: space.theme
                    library: space.services.recitations
                    project: space.editor.project
                    positionUs: space.editor.preview.positionUs
                    onImportRequested: source => space.transfer.acquire(source, source.anchorUs)
                }
            }
            Loader {
                active: Boolean(space.services?.link) && (space.visible && space.section === 2 || initialized)
                property bool initialized: false
                onLoaded: initialized = true
                sourceComponent: LinkImportPanel {
                    theme: space.theme
                    symbolFont: space.editor.symbolFont
                    downloader: space.services.link
                    projectId: space.editor.project.id
                }
            }
        }
        RowLayout {
            visible: Boolean(space.transfer?.busy) && !review.opened && (!space.shortcutsPane || !space.transfer?.pendingVisual?.provider)
            Layout.fillWidth: true
            AppProgressBar {
                Layout.fillWidth: true
                indeterminate: (space.transfer?.progress ?? -1) < 0
                value: space.transfer?.progress ?? 0
                Accessible.name: qsTrId("media.source.importing")
            }
            AppButton { text: qsTrId("common.cancel"); onClicked: space.transfer.cancel() }
        }
    }
    RecitationReviewDialog { id: review; transfer: space.transfer; theme: space.theme }
}
