pragma ComponentBehavior: Bound
import QtQuick
import QtQuick.Controls

GridView {
    id: view
    objectName: "visualGallery"
    required property var theme
    required property var library
    property bool previewsEnabled: true
    readonly property int columns: Math.max(1, Math.min(3, Math.floor(width / 144)))
    readonly property bool loading: !!library?.busy
    readonly property bool pageable: visible && !heldCard && width > 0 && height > 0 && !!library?.more && !library.busy && !library.status
    readonly property real rowsHeight: Math.ceil(count / columns) * cellHeight
    readonly property bool nearEnd: contentY > originY && rowsHeight - (contentY - originY) - height <= 2
    property bool requestedAtEnd: false
    property int countAtRequest: 0
    property Item hoveredCard: null
    property Item playingCard: null
    property Item heldCard: null
    signal selected(var source)
    signal sourceDragged(var source, point scenePosition)
    signal sourceDropped(var source, point scenePosition)
    signal sourceDragCanceled()

    clip: true
    boundsBehavior: Flickable.StopAtBounds
    model: library
    cellWidth: Math.max(1, Math.floor(width / columns))
    cellHeight: Math.min(140, cellWidth * 0.62) + 32
    interactive: heldCard === null
    ScrollBar.vertical: ScrollBar {}
    onPageableChanged: paging.restart()
    onLoadingChanged: {
        if (!loading && requestedAtEnd && count === countAtRequest) {
            requestedAtEnd = false
            paging.restart()
        }
    }
    onRowsHeightChanged: paging.restart()
    onHeightChanged: paging.restart()
    onNearEndChanged: {
        if (!nearEnd) requestedAtEnd = false
        paging.restart()
    }
    Timer {
        id: paging
        interval: 0
        onTriggered: {
            view.forceLayout()
            if (view.pageable && (view.rowsHeight <= view.height || (view.nearEnd && !view.requestedAtEnd))) {
                view.requestedAtEnd = view.nearEnd
                view.countAtRequest = view.count
                view.library.loadMore()
            }
        }
    }

    onHoveredCardChanged: { playingCard = null; dwell.restart() }
    onPreviewsEnabledChanged: { if (!previewsEnabled) hoveredCard = null }
    onVisibleChanged: { if (!visible) hoveredCard = null }
    Timer { id: dwell; interval: 150; onTriggered: view.playingCard = view.hoveredCard }
    VisualVideoPreview {
        objectName: "visualHoverPreview"
        parent: view.hoveredCard?.previewHost ?? view
        anchors.fill: parent
        z: 1
        theme: view.theme
        requested: view.visible && view.previewsEnabled && !view.moving && !view.heldCard && !!view.hoveredCard
        active: requested && !!view.playingCard
        videoUrl: view.playingCard?.sourceItem.previewVideo || view.playingCard?.sourceItem.url || ""
        loop: true
        onFailed: view.hoveredCard = null
    }
    delegate: VisualCard {
        id: card
        width: view.cellWidth
        height: view.cellHeight
        theme: view.theme
        onClicked: view.selected(sourceItem)
        onPreviewHovered: hovered => {
            if (hovered && view.previewsEnabled) view.hoveredCard = card
            else if (view.hoveredCard === card) view.hoveredCard = null
        }
        onHoldChanged: held => {
            if (held) view.heldCard = card
            else if (view.heldCard === card) view.heldCard = null
        }
        onDragged: scenePosition => {
            view.hoveredCard = null
            view.sourceDragged(sourceItem, scenePosition)
        }
        onDropped: scenePosition => view.sourceDropped(sourceItem, scenePosition)
        onDragCanceled: view.sourceDragCanceled()
    }
    footer: Grid {
        objectName: "visualSkeletons"
        columns: view.columns
        readonly property int rows: !view.loading ? 0 : view.count ? 1 : Math.max(1, Math.ceil(view.height / view.cellHeight))
        width: view.width
        height: rows * view.cellHeight
        Repeater {
            model: parent.rows * view.columns
            Item {
                width: view.cellWidth
                height: view.cellHeight
                Rectangle {
                    anchors { left: parent.left; right: parent.right; top: parent.top; margins: 3 }
                    height: Math.max(0, parent.height - 32)
                    radius: 4
                    color: view.theme.surface
                }
                Rectangle {
                    x: 3; y: parent.height - 22
                    width: parent.width * 0.64; height: 9
                    radius: 3
                    color: view.theme.line
                }
            }
        }
        SequentialAnimation on opacity {
            running: view.visible && view.loading
            loops: Animation.Infinite
            NumberAnimation { to: 0.55; duration: 620 }
            NumberAnimation { to: 1; duration: 620 }
        }
    }
}
