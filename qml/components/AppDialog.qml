import QtQuick
import QtQuick.Controls

Dialog {
    id: dialog
    padding: 16
    background: Rectangle {
        radius: 12
        color: dialog.palette.window
        border.color: dialog.palette.mid
    }
    header: Label {
        visible: text.length > 0
        text: dialog.title
        padding: 16
        font.pixelSize: 20
        font.weight: Font.DemiBold
        color: dialog.palette.windowText
        wrapMode: Text.Wrap
        background: Item {
            Rectangle { anchors.bottom: parent.bottom; width: parent.width; height: 1; color: dialog.palette.mid }
        }
    }
    footer: DialogButtonBox {
        visible: count > 0
        spacing: 8
        padding: 12
        delegate: AppButton {}
        background: Item {}
    }
    Overlay.modal: Rectangle { color: Qt.alpha(dialog.palette.shadow, 0.65) }
}
