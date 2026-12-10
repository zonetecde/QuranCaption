import QtQuick
import QtQuick.Controls
import QtQuick.Layouts

Menu {
    id: popup

    required property AppTheme theme
    readonly property bool mobile: Qt.platform.os === "android" || Qt.platform.os === "ios"
    property bool showShortcuts: !mobile

    popupType: Popup.Item
    width: Math.min((parent?.Window.window?.width ?? 320) - 12, mobile ? 280 : 248)
    padding: mobile ? 5 : 2
    margins: mobile ? 6 : 1

    background: Rectangle {
        color: popup.theme.surface
        border.color: popup.theme.line
    }

    component Command: MenuItem {
        id: entry
        readonly property EditorMenu editorMenu: menu as EditorMenu
        property string shortcutText
        Accessible.description: shortcutText
        implicitHeight: editorMenu?.mobile ? 48 : 26
        leftPadding: 14
        rightPadding: 14
        hoverEnabled: true

        contentItem: RowLayout {
            spacing: 16

            Label {
                text: entry.text
                font: entry.font
                color: (entry.enabled ? entry.editorMenu?.theme.text : entry.editorMenu?.theme.muted) ?? "transparent"
                elide: Text.ElideRight
                Layout.fillWidth: true
            }

            Label {
                objectName: entry.objectName ? entry.objectName + "-shortcut" : ""
                visible: entry.editorMenu?.showShortcuts === true && text.length > 0
                text: entry.shortcutText
                font: entry.font
                color: (entry.enabled ? entry.editorMenu?.theme.secondaryText : entry.editorMenu?.theme.muted) ?? "transparent"
            }
        }

        background: Rectangle {
            color: entry.editorMenu && entry.enabled && (entry.highlighted || entry.hovered)
                ? entry.editorMenu.theme.line : "transparent"
        }
    }
}
