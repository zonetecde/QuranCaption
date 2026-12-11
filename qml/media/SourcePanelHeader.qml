pragma ComponentBehavior: Bound
import QtQuick
import QtQuick.Controls
import QtQuick.Layouts
import "../components"

Item {
    id: header
    required property AppTheme theme
    required property string title
    required property string currentText
    required property var options
    property string symbolFont: ApplicationWindow.window?.menuBar?.symbolFont ?? ""
    signal chosen(string value)
    implicitHeight: menu.mobile ? 48 : 44
    Layout.fillWidth: true

    RowLayout {
        anchors.fill: parent
        anchors.leftMargin: 12
        anchors.rightMargin: 6
        spacing: 4
        Label {
            Layout.fillWidth: true
            Layout.minimumWidth: 0
            elide: Text.ElideRight
            text: header.title
            color: header.theme.text
            font.weight: Font.DemiBold
            font.pixelSize: header.theme.sectionSize
        }
        AppButton {
            id: trigger
            objectName: "panelHeaderMenuButton"
            visible: header.currentText.length > 0
            flat: true
            horizontalPadding: 8
            font.weight: Font.DemiBold
            font.pixelSize: header.theme.sectionSize
            Layout.maximumWidth: header.width * 0.6
            text: header.currentText
            Accessible.name: header.title + ", " + text
            onClicked: menu.visible ? menu.close() : menu.open()
            contentItem: RowLayout {
                spacing: 3
                Label {
                    Layout.fillWidth: true
                    elide: Text.ElideRight
                    text: trigger.text
                    font: trigger.font
                    color: header.theme.secondaryText
                }
                Label {
                    text: header.symbolFont ? "expand_more" : "▾"
                    font.family: header.symbolFont || Qt.application.font.family
                    font.pixelSize: 18
                    color: header.theme.secondaryText
                }
            }
            EditorMenu {
                id: menu
                theme: header.theme
                x: trigger.width - width
                y: trigger.height
                closePolicy: Popup.CloseOnEscape | Popup.CloseOnPressOutsideParent
                Instantiator {
                    model: header.options
                    delegate: EditorMenu.Command {
                        required property var modelData
                        objectName: "panelOption-" + modelData.value
                        text: modelData.text
                        enabled: modelData.enabled ?? true
                        onTriggered: header.chosen(modelData.value)
                    }
                    onObjectAdded: (index, item) => menu.insertItem(index, item)
                    onObjectRemoved: (index, item) => menu.removeItem(item)
                }
            }
        }
    }
    Rectangle {
        anchors.bottom: parent.bottom
        width: parent.width
        height: 1
        color: header.theme.line
    }
}
