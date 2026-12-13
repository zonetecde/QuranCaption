pragma ComponentBehavior: Bound

import QtQuick
import "../components"

EditorMenu {
    id: trackMenu

    required property var store
    required property var lanes
    required property bool selectedTrackShortcutsEnabled
    required property var selectedTrackHeader
    property TimelineTrackHeader trackHeader

    readonly property int trackRow: lanes.findIndex(lane => lane.id === trackHeader?.trackId)
    readonly property string trackKind: lanes[trackRow]?.kind || ""
    readonly property bool trackOutputEnabled: lanes[trackRow]?.outputEnabled !== false
    readonly property bool trackLocked: Boolean(lanes[trackRow]?.locked)

    Shortcut {
        id: renameKey
        sequence: "F2"
        enabled: trackMenu.visible ? renameItem.enabled : trackMenu.selectedTrackShortcutsEnabled
        autoRepeat: false
        onActivated: trackMenu.visible ? renameItem.click() : trackMenu.selectedTrackHeader?.()?.beginRename()
    }
    Shortcut {
        id: outputKey
        sequence: "H"
        enabled: trackMenu.visible ? outputItem.enabled : trackMenu.selectedTrackShortcutsEnabled
            && typeof trackMenu.store.setTrackOutputEnabled === "function"
        autoRepeat: false
        onActivated: trackMenu.visible ? outputItem.click() : trackMenu.selectedTrackHeader?.()?.toggleOutput()
    }
    Shortcut {
        id: upKey
        sequence: "Up"
        enabled: trackMenu.visible && upItem.enabled
        autoRepeat: false
        onActivated: upItem.click()
    }
    Shortcut {
        id: downKey
        sequence: "Down"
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
        symbol: "edit"
        objectName: "renameTrackMenuItem"
        text: qsTrId("editor.timeline.renameTrack")
        shortcutText: renameKey.nativeText
        enabled: trackMenu.trackRow >= 0
        onTriggered: trackMenu.trackHeader?.beginRename()
    }
    EditorMenu.Command {
        id: upItem
        symbol: "keyboard_arrow_up"
        objectName: "moveTrackUpMenuItem"
        text: qsTrId("editor.timeline.moveTrackUp")
        shortcutText: upKey.nativeText
        enabled: !trackMenu.trackLocked && trackMenu.trackRow > 0 && !trackMenu.lanes[trackMenu.trackRow - 1]?.locked
            && trackMenu.lanes[trackMenu.trackRow - 1]?.kind === trackMenu.trackKind
        onTriggered: trackMenu.store.moveTrack(trackMenu.trackHeader.trackId, -1)
    }
    EditorMenu.Command {
        id: downItem
        symbol: "keyboard_arrow_down"
        objectName: "moveTrackDownMenuItem"
        text: qsTrId("editor.timeline.moveTrackDown")
        shortcutText: downKey.nativeText
        enabled: !trackMenu.trackLocked && trackMenu.trackRow >= 0 && !trackMenu.lanes[trackMenu.trackRow + 1]?.locked
            && trackMenu.lanes[trackMenu.trackRow + 1]?.kind === trackMenu.trackKind
        onTriggered: trackMenu.store.moveTrack(trackMenu.trackHeader.trackId, 1)
    }
    EditorMenu.Command {
        id: outputItem
        symbol: trackMenu.trackKind === "audio" ? (trackMenu.trackOutputEnabled ? "volume_off" : "volume_up")
            : (trackMenu.trackOutputEnabled ? "visibility_off" : "visibility")
        objectName: "trackOutputMenuItem"
        text: trackMenu.trackHeader?.outputActionText ?? ""
        shortcutText: outputKey.nativeText
        enabled: trackMenu.trackRow >= 0 && Boolean(trackMenu.trackHeader?.canToggleOutput)
        onTriggered: trackMenu.trackHeader.toggleOutput()
    }
    EditorMenu.Command {
        objectName: "trackLockMenuItem"
        symbol: trackMenu.trackLocked ? "lock_open" : "lock"
        text: trackMenu.trackLocked ? qsTrId("editor.timeline.unlockTrack") : qsTrId("editor.timeline.lockTrack")
        enabled: trackMenu.trackRow >= 0 && typeof trackMenu.store.setTrackLocked === "function"
        onTriggered: trackMenu.store.setTrackLocked(trackMenu.trackHeader.trackId, !trackMenu.trackLocked)
    }
    EditorMenu.Command {
        id: deleteTrackItem
        symbol: "delete"
        destructive: true
        objectName: "deleteTrackMenuItem"
        text: qsTrId("editor.timeline.deleteTrack")
        shortcutText: trackDeleteKey.nativeText
        enabled: trackMenu.trackRow >= 0 && !trackMenu.trackLocked && !trackMenu.lanes[trackMenu.trackRow].quran
        onTriggered: trackMenu.store.removeTrack(trackMenu.trackHeader.trackId)
    }
}
