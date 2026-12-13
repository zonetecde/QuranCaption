pragma ComponentBehavior: Bound

import QtQuick
import "../components"
import QtQuick.Controls

AppTextField {
    id: editor
    required property var store
    required property string trackId
    objectName: "timelineTrackName-" + trackId
    anchors.fill: parent
    anchors.margins: 1
    visible: false
    selectByMouse: true
    Accessible.name: qsTrId("editor.timeline.renameTrack")
    onAccepted: {
        if (store.renameTrack(trackId, text))
            visible = false
    }
    onActiveFocusChanged: {
        if (!activeFocus)
            visible = false
    }
    Keys.onEscapePressed: editor.visible = false
}
