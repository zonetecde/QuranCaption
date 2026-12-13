pragma ComponentBehavior: Bound

import QtQuick
import QtQuick.Controls
import "../components"

SplitView {
    id: dock

    required property var theme
    property bool leadingVisible: false
    property bool mediaSourcesVisible: false
    property real mediaFraction: 0.5
    property bool detailsVisible: false
    property bool detailsBelow: false
    property bool timelineVisible: false
    property real initialTimelineHeight: 0
    property string starterProjectId
    property real leadingPreferredWidth: Math.min(250, width * 0.24)
    readonly property int dividerSize: 6
    readonly property real defaultTimelineHeight: initialTimelineHeight > 0
        ? Math.min(initialTimelineHeight, Math.max(0, vertical.height - upper.SplitView.minimumHeight - dividerSize))
        : Math.round(vertical.height * 0.49)

    onStarterProjectIdChanged: {
        if (starterProjectId)
            timeline.SplitView.preferredHeight = Qt.binding(() => dock.defaultTimelineHeight)
    }

    readonly property alias leadingPane: leading
    readonly property alias centerPane: center
    readonly property alias detailsPane: details
    readonly property alias timelinePane: timeline
    readonly property alias transitionPane: transitions

    orientation: Qt.Horizontal
    handle: Divider { objectName: "editorLeadingDivider" }

    /**
     * Moves both row dividers from the leading handle.
     * @param {number} topHeight Requested height of the upper row.
     */
    function resizeRows(topHeight) {
        const available = upper.height + timeline.height
        timeline.SplitView.preferredHeight = Math.max(timeline.SplitView.minimumHeight,
            Math.min(available - upper.SplitView.minimumHeight, available - topHeight))
    }

    component Divider: Rectangle {
        implicitWidth: dock.dividerSize
        implicitHeight: dock.dividerSize
        color: dock.theme.panel
        Rectangle {
            anchors.centerIn: parent
            width: parent.width > parent.height ? parent.width : 2
            height: parent.width > parent.height ? 2 : parent.height
            color: parent.SplitHandle.hovered || parent.SplitHandle.pressed ? dock.theme.accent : dock.theme.line
        }
    }

    Item {
        visible: dock.leadingVisible
        SplitView.minimumWidth: Math.min(140, dock.width * 0.21)
        SplitView.preferredWidth: dock.leadingPreferredWidth

        Item {
            id: leading
            anchors.left: parent.left
            anchors.right: parent.right
            height: dock.mediaSourcesVisible ? Math.round((parent.height - dock.dividerSize) * dock.mediaFraction)
                : transitions.visible ? upper.height : parent.height
            clip: true
        }
        Item {
            id: transitions
            visible: dock.timelineVisible
            anchors.left: parent.left
            anchors.right: parent.right
            y: dock.mediaSourcesVisible ? leading.height + dock.dividerSize : timeline.y
            height: parent.height - y
            clip: true
        }
        VerticalResizeHandle {
            objectName: "editorTransitionDivider"
            anchors.bottom: transitions.top
            height: dock.mediaSourcesVisible ? dock.dividerSize : Math.max(0, transitions.y - upper.height)
            visible: transitions.visible
            referenceHeight: leading.height
            accent: dock.theme.accent
            onResizeTo: topHeight => {
                if (dock.mediaSourcesVisible)
                    dock.mediaFraction = Math.max(0.18, Math.min(0.82, topHeight / Math.max(1, parent.height - height)))
                else
                    dock.resizeRows(topHeight)
            }
        }
    }

    SplitView {
        id: vertical
        SplitView.fillWidth: true
        SplitView.minimumWidth: Math.min(280, dock.width * 0.36)
        orientation: Qt.Vertical
        handle: Divider { objectName: "editorTimelineDivider" }

        SplitView {
            id: upper
            SplitView.fillHeight: true
            SplitView.minimumHeight: Math.min(140, vertical.height * 0.40)
            orientation: dock.detailsBelow ? Qt.Vertical : Qt.Horizontal
            handle: Divider { objectName: "editorTrailingDivider" }

            Item {
                id: center
                SplitView.fillWidth: true
                SplitView.fillHeight: true
                SplitView.minimumWidth: Math.min(220, upper.width * 0.50)
                SplitView.minimumHeight: Math.min(100, upper.height * 0.32)
                clip: true
            }
            Item {
                id: details
                visible: dock.detailsVisible
                SplitView.minimumWidth: Math.min(152, upper.width * 0.27)
                SplitView.preferredWidth: dock.mediaSourcesVisible ? Math.min(440, dock.width * 0.31)
                    : Math.min(280, dock.width * 0.25)
                SplitView.minimumHeight: Math.min(110, upper.height * 0.36)
                SplitView.preferredHeight: Math.round(upper.height * 0.59)
                clip: true
            }
        }

        Item {
            id: timeline
            visible: dock.timelineVisible
            SplitView.minimumHeight: Math.min(154, vertical.height * 0.39)
            SplitView.preferredHeight: dock.defaultTimelineHeight
            clip: true
        }
    }
}
