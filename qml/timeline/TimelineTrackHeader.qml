pragma ComponentBehavior: Bound

import QtQuick
import QtQuick.Controls

Rectangle {
    id: header
    required property var theme
    required property var store
    required property string trackId
    required property string trackName
    required property bool dropTarget
    property bool outputEnabled: true
    property bool locked: false
    property string symbolFont

    readonly property bool editing: nameInput.visible
    signal contextRequested(point scenePosition)
    signal renameStarted()

    objectName: "timelineTrack-" + trackId
    color: dropTarget ? theme.elevated : theme.surface
    border.color: dropTarget ? theme.accent : theme.line
    clip: true
    Accessible.role: trackId ? Accessible.Button : Accessible.StaticText
    Accessible.name: trackName
    Accessible.description: locked ? qsTrId("editor.timeline.lockedStatus")
        : outputEnabled ? "" : qsTrId("editor.timeline.outputDisabled")
    Accessible.onPressAction: header.contextRequested(header.mapToItem(null, 0, header.height))

    /** Opens the inline track-name editor and selects the existing label. */
    function beginRename() {
        if (!trackId)
            return
        renameStarted()
        nameInput.text = trackName
        nameInput.visible = true
        nameInput.forceActiveFocus()
        nameInput.selectAll()
    }

    Label {
        anchors.fill: parent
        leftPadding: 8
        rightPadding: lockIcon.visible ? lockIcon.width + 9 : 5
        verticalAlignment: Text.AlignVCenter
        color: header.dropTarget ? header.theme.text : header.theme.muted
        elide: Text.ElideRight
        text: header.trackName
        opacity: header.outputEnabled ? 1 : 0.55
        visible: !nameInput.visible

        MouseArea {
            anchors.fill: parent
            enabled: Boolean(header.trackId)
            acceptedButtons: Qt.LeftButton | Qt.RightButton
            onDoubleClicked: mouse => {
                if (mouse.button === Qt.LeftButton)
                    header.beginRename()
            }
            onClicked: mouse => {
                if (mouse.button === Qt.RightButton)
                    header.contextRequested(mapToItem(null, mouse.x, mouse.y))
            }
            onPressAndHold: mouse => {
                if (mouse.button === Qt.LeftButton)
                    header.contextRequested(mapToItem(null, mouse.x, mouse.y))
            }
        }
    }

    Label {
        id: lockIcon
        anchors.right: parent.right
        anchors.rightMargin: 5
        anchors.verticalCenter: parent.verticalCenter
        visible: header.locked && header.symbolFont.length > 0 && !nameInput.visible
        enabled: false
        text: "lock"
        font.family: header.symbolFont
        font.pixelSize: 13
        color: header.theme.muted
    }

    TextField {
        id: nameInput
        objectName: "timelineTrackName-" + header.trackId
        anchors.fill: parent
        anchors.margins: 1
        visible: false
        selectByMouse: true
        Accessible.name: qsTrId("editor.timeline.renameTrack")
        onAccepted: {
            if (header.store.renameTrack(header.trackId, text))
                visible = false
        }
        onActiveFocusChanged: {
            if (!activeFocus)
                visible = false
        }
        Keys.onEscapePressed: visible = false
    }
}
