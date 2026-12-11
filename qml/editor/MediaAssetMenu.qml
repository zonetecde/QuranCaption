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
    EditorMenu.Command {
        text: qsTrId("editor.mediaBin.insert")
        shortcutText: bin.insertShortcutText
        onTriggered: bin.store.insertAsset(commands.assetId, bin.preview.positionUs)
    }
    EditorMenu.Command {
        text: qsTrId("editor.mediaBin.relocate")
        enabled: !bin.store.importing
        onTriggered: commands.relocateRequested(commands.assetId)
    }
    MenuSeparator {}
    EditorMenu.Command {
        text: bin.clips.some(clip => clip.assetId === commands.assetId)
            ? qsTrId("editor.mediaBin.removeClips") : qsTrId("editor.mediaBin.remove")
        onTriggered: bin.store.removeAsset(commands.assetId)
    }
}
