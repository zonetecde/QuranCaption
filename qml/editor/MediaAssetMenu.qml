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
        text: qsTrId("editor.mediaBin.insert")
        shortcutText: bin.insertShortcutText
        onTriggered: bin.insertAtPlayhead(commands.assetId)
    }
    EditorMenu.Command {
        text: qsTrId("editor.mediaBin.relocate")
        enabled: !bin.store.importing
        onTriggered: commands.relocateRequested(commands.assetId)
    }
    EditorMenu.Command {
        visible: /^https?:\/\//i.test(commands.originalPage)
        height: visible ? implicitHeight : 0
        text: qsTrId("visual.original")
        onTriggered: Qt.openUrlExternally(commands.originalPage)
    }
    MenuSeparator {}
    EditorMenu.Command {
        text: bin.clips.some(clip => clip.assetId === commands.assetId)
            ? qsTrId("editor.mediaBin.removeClips") : qsTrId("editor.mediaBin.remove")
        onTriggered: bin.store.removeAsset(commands.assetId)
    }
}
