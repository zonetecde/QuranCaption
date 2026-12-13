pragma ComponentBehavior: Bound

import QtQuick
import "../components"
import QtQuick.Controls

ToolButton {
    id: button
    objectName: "subtitleReviewButton"
    required property string symbolFont
    required property int count
    property alias popup: popup
    implicitWidth: 48
    implicitHeight: 48
    text: symbolFont ? "fact_check" : qsTrId("segmentation.reviewShort")
    font.family: symbolFont
    Accessible.name: qsTrId("segmentation.reviewCount").arg(count)
    ToolTip.visible: hovered
    ToolTip.text: Accessible.name
    onClicked: popup.open()
    onVisibleChanged: if (!visible && popup.opened) popup.close()

    AppDialog {
        id: popup
        parent: Overlay.overlay
        anchors.centerIn: parent
        width: Math.min(380, parent.width - 16)
        height: Math.min(460, parent.height - 16)
        modal: true
        focus: true
        standardButtons: Dialog.Close
        contentItem: Item {}
    }
}
