pragma ComponentBehavior: Bound

import QtQuick.Controls
import "../components"

EditorMenu {
    id: commands
    required property var bin
    signal relocateRequested(string assetId)
    objectName: "mediaAssetMenu"
    theme: bin.theme
    property string assetId
    readonly property var origin: bin.assets.find(asset => asset.id === assetId)?.source
    readonly property string originalPage: origin?.pageUrl || origin?.sourceUrl || ""
    EditorMenu.Command {
        symbol: "add_to_queue"
        text: qsTrId("editor.mediaBin.insert")
        shortcutText: bin.insertShortcutText
        onTriggered: bin.insertAtPlayhead(commands.assetId)
    }
    EditorMenu.Command {
        symbol: "folder_open"
        text: qsTrId("editor.mediaBin.relocate")
        enabled: !bin.store.importing
        onTriggered: commands.relocateRequested(commands.assetId)
    }
    EditorMenu.Command {
        visible: /^https?:\/\//i.test(commands.originalPage)
        height: visible ? implicitHeight : 0
        symbol: "open_in_new"
        text: qsTrId("visual.original")
        onTriggered: Qt.openUrlExternally(commands.originalPage)
    }
    MenuSeparator {}
    EditorMenu.Command {
        symbol: "delete"
        destructive: true
        text: bin.clips.some(clip => clip.assetId === commands.assetId)
            ? qsTrId("editor.mediaBin.removeClips") : qsTrId("editor.mediaBin.remove")
        onTriggered: bin.store.removeAsset(commands.assetId)
    }
}
