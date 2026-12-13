pragma ComponentBehavior: Bound
import QtQuick
import QtQuick.Controls

ItemDelegate {
    id: root
    required property var sourceItem
    required property var theme
    readonly property Item previewHost: thumbnail
    property bool touchArmed: false
    signal previewHovered(bool hovered)
    signal holdChanged(bool held)
    signal dragged(point scenePosition)
    signal dropped(point scenePosition)
    signal dragCanceled()
    padding: 1
    hoverEnabled: true
    Accessible.name: [sourceItem.title, sourceItem.author, qsTrId("visual." + sourceItem.provider)].filter(Boolean).join(" · ")
    onTouchArmedChanged: holdChanged(touchArmed)
    HoverHandler {
        enabled: root.sourceItem.type === "video" && Qt.platform.os !== "android" && Qt.platform.os !== "ios"
        acceptedDevices: PointerDevice.Mouse | PointerDevice.TouchPad
        onHoveredChanged: root.previewHovered(hovered)
    }
    TapHandler {
        acceptedDevices: PointerDevice.TouchScreen
        onLongPressed: root.touchArmed = true
        onPressedChanged: { if (!pressed && !touchDrag.active) root.touchArmed = false }
    }
    component SourceDrag: MediaDragHandler {
        onMoved: position => root.dragged(position)
        onDropped: position => root.dropped(position)
        onDragCanceled: root.dragCanceled()
    }
    SourceDrag { acceptedDevices: PointerDevice.Mouse | PointerDevice.TouchPad }
    SourceDrag {
        id: touchDrag
        acceptedDevices: PointerDevice.TouchScreen
        // Keep tracking the original finger press while the grid can still claim a swipe.
        dragThreshold: root.touchArmed ? Qt.styleHints.startDragDistance : 32767
        onActiveChanged: { if (!active) root.touchArmed = false }
    }
    background: Rectangle {
        radius: 8
        color: Qt.alpha(root.theme.bg, 0.3)
        border.color: root.visualFocus ? root.theme.accent : root.hovered ? Qt.alpha(root.theme.accent, 0.5) : root.theme.line
    }
    contentItem: Column {
        Rectangle {
            id: thumbnail
            width: parent.width
            height: Math.max(0, parent.height - caption.height)
            color: "black"
            topLeftRadius: 7
            topRightRadius: 7
            Image {
                anchors.fill: parent
                anchors.margins: 2
                source: root.sourceItem.thumbnail || ""
                asynchronous: true
                sourceSize.width: 360
                fillMode: Image.PreserveAspectFit
            }
            Label {
                z: 2
                anchors { right: parent.right; bottom: parent.bottom; margins: 4 }
                visible: root.sourceItem.duration > 0
                padding: 2
                leftPadding: 4
                rightPadding: 4
                font.pixelSize: 10
                text: qsTrId("visual.seconds").arg(Math.round(root.sourceItem.duration || 0))
                color: "white"
                background: Rectangle { color: "black"; opacity: 0.7; radius: 4 }
            }
        }
        Row {
            id: caption
            width: parent.width
            padding: 6
            spacing: 4
            Label {
                width: Math.max(0, caption.width - 2 * caption.padding - dimensions.width - caption.spacing)
                text: root.sourceItem.author || root.sourceItem.title || qsTrId("visual." + root.sourceItem.provider)
                color: root.theme.muted
                font.pixelSize: 10
                elide: Text.ElideRight
            }
            Label {
                id: dimensions
                text: root.sourceItem.width > 0 && root.sourceItem.height > 0
                    ? qsTrId("visual.dimensions").arg(root.sourceItem.width).arg(root.sourceItem.height) : ""
                color: root.theme.muted
                font.pixelSize: 10
            }
        }
    }
}
