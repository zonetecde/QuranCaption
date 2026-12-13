pragma ComponentBehavior: Bound
import QtQuick
import QtQuick.Controls
import QtQuick.Layouts
import "../components"

ColumnLayout {
    id: support
    required property var theme
    property string copied: ""
    property string symbolFont
    spacing: 12
    onVisibleChanged: if (!visible) copied = ""

    component SupportAction: AppButton {
        id: action
        required property color tint
        required property string symbol
        Layout.fillWidth: true
        implicitHeight: 44
        background: Rectangle {
            radius: 8
            border.color: action.visualFocus ? support.theme.accent : Qt.tint(support.theme.line, Qt.alpha(action.tint, action.hovered ? 0.55 : 0.25))
            color: action.hovered || action.down ? Qt.alpha(action.tint, 0.08) : "transparent"
        }
        contentItem: Item {
            implicitHeight: label.implicitHeight
            implicitWidth: label.implicitWidth
            Row {
                id: label
                anchors.centerIn: parent
                spacing: 8
                Label {
                    anchors.verticalCenter: parent.verticalCenter
                    visible: !!support.symbolFont
                    font.family: support.symbolFont
                    font.pixelSize: 16
                    text: action.symbol
                    color: caption.color
                }
                Label {
                    id: caption
                    text: action.text
                    font.pixelSize: 13
                    font.weight: Font.Medium
                    color: Qt.tint(support.theme.secondaryText, Qt.alpha(action.tint, 0.75))
                }
            }
        }
    }

    Label {
        Layout.fillWidth: true
        text: qsTrId("prefs.donationHelp")
        color: support.theme.muted
        wrapMode: Text.Wrap
    }
    GridLayout {
        Layout.fillWidth: true
        columns: width < 360 ? 1 : 2
        SupportAction {
            objectName: "donatePayPal"
            tint: "#ff4f9a"
            symbol: "favorite"
            text: qsTrId("prefs.paypal")
            onClicked: Qt.openUrlExternally("https://www.paypal.me/rayanestaszewski")
        }
        SupportAction {
            tint: "#ff5f5f"
            symbol: "coffee"
            text: qsTrId("prefs.kofi")
            onClicked: Qt.openUrlExternally("https://ko-fi.com/vzero")
        }
    }
    Label {
        Layout.topMargin: 8
        text: qsTrId("prefs.wallets")
        color: support.theme.text
        font.weight: Font.Medium
        font.pixelSize: 18
    }
    Repeater {
        model: [
            {name: "USDT · BNB Smart Chain / BEP20", address: "0x198Fa29a8d27Bcd2562F6f3C290d0e62e25a7ca2"},
            {name: "ETH · Ethereum", address: "0x2e605DdffDD101Ca05AC4DE282070cB1dEb6cd16"},
            {name: "BTC · Bitcoin", address: "bc1qrfkg65ng4mwnvv4hane5h296cz77kn96z88vjs"},
            {name: "SOL · Solana", address: "9Hjb3VKNoGxEwUMcPQSHqGoTRgicafRLdRJS7pLuEybu"}
        ]
        Frame {
            id: wallet
            required property var modelData
            Layout.fillWidth: true
            padding: 10
            background: Rectangle { radius: 8; color: support.theme.panel; border.color: support.theme.line }
            contentItem: ColumnLayout {
                RowLayout {
                    Layout.fillWidth: true
                    Label {
                        Layout.fillWidth: true
                        text: wallet.modelData.name
                        wrapMode: Text.Wrap
                        font.weight: Font.Medium
                        color: support.theme.text
                    }
                    AppButton {
                        objectName: "copyWallet-" + wallet.modelData.name.split(" ")[0]
                        flat: true
                        text: support.copied === wallet.modelData.address ? qsTrId("prefs.copied") : qsTrId("prefs.copy")
                        Accessible.name: qsTrId("prefs.copyWallet").arg(wallet.modelData.name)
                        onClicked: {
                            address.selectAll()
                            address.copy()
                            address.deselect()
                            support.copied = wallet.modelData.address
                        }
                    }
                }
                TextEdit {
                    id: address
                    Layout.fillWidth: true
                    text: wallet.modelData.address
                    readOnly: true
                    selectByMouse: true
                    wrapMode: TextEdit.WrapAnywhere
                    color: support.theme.secondaryText
                    font.family: support.theme.monoFamily
                    font.pixelSize: 11
                }
            }
        }
    }
    SupportAction {
        tint: "#5865f2"
        symbol: "forum"
        text: qsTrId("prefs.discord")
        onClicked: Qt.openUrlExternally("https://discord.gg/Hxfqq2QA2J")
    }
}
