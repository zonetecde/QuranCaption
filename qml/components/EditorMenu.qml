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
    horizontalPadding: 8
    verticalPadding: 6
    margins: mobile ? 6 : 1

    background: Rectangle {
        radius: 6
        color: Qt.tint(popup.theme.panel, Qt.alpha(popup.theme.bg, 0.08))
        border.color: popup.theme.line
    }

    component Command: MenuItem {
        id: entry
        readonly property EditorMenu editorMenu: menu as EditorMenu
        property string shortcutText
        property string symbol
        property bool destructive: false
        Accessible.description: shortcutText
        implicitHeight: editorMenu?.mobile ? 48 : 32
        leftPadding: 10
        rightPadding: 10
        opacity: enabled ? 1 : 0.5
        font.pixelSize: 14
        hoverEnabled: true

        contentItem: RowLayout {
            spacing: 8
            Label {
                readonly property string family: ApplicationWindow.window?.menuBar?.symbolFont ?? ""
                visible: Boolean(entry.symbol && family)
                text: entry.symbol
                font.family: family
                font.pixelSize: 16
                color: entry.destructive ? entry.editorMenu?.theme.error ?? entry.palette.text : entry.palette.text
                Accessible.ignored: true
            }

            Label {
                text: entry.text
                font: entry.font
                color: (entry.destructive ? entry.editorMenu?.theme.error : entry.editorMenu?.theme.text) ?? entry.palette.text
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
            radius: 6
            color: entry.editorMenu && entry.enabled && (entry.highlighted || entry.hovered)
                ? entry.editorMenu.theme.surface : "transparent"
        }
    }
}
