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
    padding: 3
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
    contentItem: Column {
        spacing: 3
        Rectangle {
            id: thumbnail
            width: parent.width
            height: Math.max(0, parent.height - caption.height - 3)
            color: root.theme.surface
            Image {
                anchors.fill: parent
                source: root.sourceItem.thumbnail || ""
                asynchronous: true
                sourceSize.width: 360
                fillMode: Image.PreserveAspectCrop
            }
            Label {
                z: 2
                anchors { right: parent.right; bottom: parent.bottom }
                visible: root.sourceItem.duration > 0
                padding: 3
                text: qsTrId("visual.seconds").arg(Math.round(root.sourceItem.duration || 0))
                color: root.theme.text
                background: Rectangle { color: root.theme.bg; opacity: 0.8 }
            }
        }
        Label {
            id: caption
            width: parent.width
            text: root.sourceItem.author || root.sourceItem.title || qsTrId("visual." + root.sourceItem.provider)
            color: root.theme.secondaryText
            elide: Text.ElideRight
        }
    }
}
