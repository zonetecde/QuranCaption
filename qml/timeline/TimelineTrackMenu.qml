pragma ComponentBehavior: Bound

import QtQuick
import "../components"

EditorMenu {
    id: trackMenu

    required property var store
    required property var lanes
    property TimelineTrackHeader trackHeader

    readonly property int trackRow: lanes.findIndex(lane => lane.id === trackHeader?.trackId)
    readonly property string trackKind: lanes[trackRow]?.kind || ""
    readonly property bool trackOutputEnabled: lanes[trackRow]?.outputEnabled !== false
    readonly property bool trackLocked: Boolean(lanes[trackRow]?.locked)

    Shortcut {
        id: renameKey
        sequence: "F2"
        enabled: trackMenu.visible && renameItem.enabled
        autoRepeat: false
        onActivated: renameItem.click()
    }
    Shortcut {
        id: upKey
        sequence: "Ctrl+Up"
        enabled: trackMenu.visible && upItem.enabled
        autoRepeat: false
        onActivated: upItem.click()
    }
    Shortcut {
        id: downKey
        sequence: "Ctrl+Down"
        enabled: trackMenu.visible && downItem.enabled
        autoRepeat: false
        onActivated: downItem.click()
    }
    Shortcut {
        id: trackDeleteKey
        sequence: "Delete"
        enabled: trackMenu.visible && deleteTrackItem.enabled
        autoRepeat: false
        onActivated: deleteTrackItem.click()
    }

    EditorMenu.Command {
        id: renameItem
        objectName: "renameTrackMenuItem"
        text: qsTrId("editor.timeline.renameTrack")
        shortcutText: renameKey.nativeText
        enabled: trackMenu.trackRow >= 0
        onTriggered: trackMenu.trackHeader?.beginRename()
    }
    EditorMenu.Command {
        id: upItem
        objectName: "moveTrackUpMenuItem"
        text: qsTrId("editor.timeline.moveTrackUp")
        shortcutText: upKey.nativeText
        enabled: !trackMenu.trackLocked && trackMenu.trackRow > 0 && !trackMenu.lanes[trackMenu.trackRow - 1]?.locked
            && trackMenu.lanes[trackMenu.trackRow - 1]?.kind === trackMenu.trackKind
        onTriggered: trackMenu.store.moveTrack(trackMenu.trackHeader.trackId, -1)
    }
    EditorMenu.Command {
        id: downItem
        objectName: "moveTrackDownMenuItem"
        text: qsTrId("editor.timeline.moveTrackDown")
        shortcutText: downKey.nativeText
        enabled: !trackMenu.trackLocked && trackMenu.trackRow >= 0 && !trackMenu.lanes[trackMenu.trackRow + 1]?.locked
            && trackMenu.lanes[trackMenu.trackRow + 1]?.kind === trackMenu.trackKind
        onTriggered: trackMenu.store.moveTrack(trackMenu.trackHeader.trackId, 1)
    }
    EditorMenu.Command {
        objectName: "trackOutputMenuItem"
        text: trackMenu.trackKind === "audio"
            ? (trackMenu.trackOutputEnabled ? qsTrId("editor.timeline.muteTrack") : qsTrId("editor.timeline.unmuteTrack"))
            : (trackMenu.trackOutputEnabled ? qsTrId("editor.timeline.hideTrack") : qsTrId("editor.timeline.showTrack"))
        enabled: trackMenu.trackRow >= 0 && typeof trackMenu.store.setTrackOutputEnabled === "function"
        onTriggered: trackMenu.store.setTrackOutputEnabled(trackMenu.trackHeader.trackId, !trackMenu.trackOutputEnabled)
    }
    EditorMenu.Command {
        objectName: "trackLockMenuItem"
        text: trackMenu.trackLocked ? qsTrId("editor.timeline.unlockTrack") : qsTrId("editor.timeline.lockTrack")
        enabled: trackMenu.trackRow >= 0 && typeof trackMenu.store.setTrackLocked === "function"
        onTriggered: trackMenu.store.setTrackLocked(trackMenu.trackHeader.trackId, !trackMenu.trackLocked)
    }
    EditorMenu.Command {
        id: deleteTrackItem
        objectName: "deleteTrackMenuItem"
        text: qsTrId("editor.timeline.deleteTrack")
        shortcutText: trackDeleteKey.nativeText
        enabled: trackMenu.trackRow >= 0 && !trackMenu.trackLocked
        onTriggered: trackMenu.store.removeTrack(trackMenu.trackHeader.trackId)
    }
}
