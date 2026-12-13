pragma ComponentBehavior: Bound
import QtQuick
import QtQuick.Controls
import QtQuick.Layouts
import "../components"

ColumnLayout {
    id: root
    required property var theme
    required property var library
    property var canvas: ({})
    property var filters: ({})
    property string provider: "pinterest"
    property var selected: null
    readonly property string autoOrientation: library?.orientation(canvas?.width ?? 0, canvas?.height ?? 0) ?? "all"
    readonly property var effective: ({type:filters?.type ?? "video", duration:filters?.duration ?? "all",
        resolution:filters?.resolution ?? 0, orientation:(filters?.orientation ?? "auto") === "auto"
            ? autoOrientation : filters.orientation})
    signal filterChanged(string key, var value)
    signal preferencesRequested(string provider)
    signal importRequested(var source)
    signal sourceDragged(var source, point scenePosition)
    signal sourceDropped(var source, point scenePosition)
    signal sourceDragCanceled()
    spacing: 10

    /** Refreshes after the first frame or a change to this project's effective filters. @returns {void} */
    function refresh() {
        if (visible && library)
            library.search(provider, searchBox.text, effective)
    }
    Timer { id: refreshTimer; interval: 0; onTriggered: root.refresh() }
    onEffectiveChanged: refreshTimer.restart()
    onProviderChanged: {
        typing.stop()
        searchBox.clear()
        view.positionViewAtBeginning()
        refreshTimer.restart()
    }
    onVisibleChanged: { if (visible) refreshTimer.restart(); else details.close() }
    Component.onCompleted: refreshTimer.restart()

    SourcePanelHeader {
        id: header
        objectName: "visualProviderHeader"
        theme: root.theme
        title: qsTrId("media.source.visual")
        currentText: qsTrId("visual." + root.provider)
        options: [{value:"pinterest", text:qsTrId("visual.pinterest")}, {value:"pexels", text:qsTrId("visual.pexels")},
                  {value:"pixabay", text:qsTrId("visual.pixabay")}]
        onChosen: value => root.provider = value
    }
    RowLayout {
        Layout.fillWidth: true
        AppTextField {
            id: searchBox
            objectName: "visualSearch"
            Layout.fillWidth: true
            leftPadding: header.symbolFont ? 30 : 10
            font.pixelSize: 12
            placeholderText: qsTrId("visual.search").arg(qsTrId("visual." + root.provider))
            maximumLength: 100
            selectByMouse: true
            onTextEdited: typing.restart()
            onAccepted: { typing.stop(); root.refresh() }
            Timer { id: typing; interval: 450; onTriggered: root.refresh() }
            Label {
                anchors { left: parent.left; leftMargin: 8; verticalCenter: parent.verticalCenter }
                visible: !!header.symbolFont
                font.family: header.symbolFont
                font.pixelSize: 16
                text: "search"
                color: root.theme.muted
                Accessible.ignored: true
            }
        }
        AppButton {
            text: qsTrId("visual.filters")
            highlighted: filtersPanel.expanded
            onClicked: filtersPanel.expanded = !filtersPanel.expanded
        }
    }
    Frame {
        Layout.fillWidth: true
        padding: 8
        background: Rectangle { radius: 8; color: Qt.alpha(root.theme.bg, 0.3); border.color: root.theme.line }
        contentItem: VisualFilters {
            id: filtersPanel
            theme: root.theme
            filters: root.filters ?? ({})
            mediaType: root.effective.type
            orientation: root.autoOrientation
            onChanged: (key, value) => root.filterChanged(key, value)
        }
    }
    VisualGallery {
        id: view
        Layout.fillWidth: true
        Layout.fillHeight: true
        theme: root.theme
        library: root.library
        previewsEnabled: !details.visible
        onSelected: source => { root.selected = source; details.open() }
        onSourceDragged: (source, scenePosition) => root.sourceDragged(source, scenePosition)
        onSourceDropped: (source, scenePosition) => root.sourceDropped(source, scenePosition)
        onSourceDragCanceled: root.sourceDragCanceled()
        Label {
            anchors.centerIn: parent
            width: Math.max(0, parent.width - 16)
            padding: 12
            wrapMode: Text.Wrap
            horizontalAlignment: Text.AlignHCenter
            color: root.theme.secondaryText
            visible: !view.count && !root.library?.busy
            text: root.library?.status ? qsTrId("visual." + root.library.status).arg(qsTrId("visual." + root.provider))
                                      : qsTrId("visual.empty")
            background: Rectangle {
                radius: 8
                color: root.library?.status ? Qt.alpha(root.theme.error, 0.1) : Qt.alpha(root.theme.bg, 0.4)
                border.color: root.library?.status ? Qt.alpha(root.theme.error, 0.35) : root.theme.line
            }
        }
    }
    Label {
        Layout.fillWidth: true
        visible: view.count > 0 && !!root.library?.status
        color: root.theme.muted
        wrapMode: Text.Wrap
        text: visible ? qsTrId("visual." + root.library.status).arg(qsTrId("visual." + root.provider)) : ""
    }
    AppButton {
        Layout.fillWidth: true
        readonly property bool needsKey: root.library?.status === "connect" || root.library?.status === "key"
        visible: !!root.library?.status && !root.library.busy
        text: needsKey ? qsTrId("visual.configure") : qsTrId("visual.retry")
        onClicked: needsKey ? root.preferencesRequested(root.provider) : root.library.loadMore()
    }
    VisualDetail {
        id: details
        theme: root.theme
        sourceItem: root.selected
        onImportRequested: source => { close(); root.importRequested(source) }
    }
}
