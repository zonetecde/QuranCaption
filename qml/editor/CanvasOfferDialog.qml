pragma ComponentBehavior: Bound

import QtQuick
import "../components"
import QtQuick.Controls
import QtQuick.Layouts

AppDialog {
    id: dialog
    objectName: "canvasOfferDialog"

    required property var store
    required property var theme
    readonly property var offer: store?.canvasOffer || ({})

    anchors.centerIn: parent
    width: Math.min(420, parent.width - 24)
    title: qsTrId("editor.canvas.matchTitle")
    modal: true
    closePolicy: Popup.NoAutoClose

    onOfferChanged: Qt.callLater(updateVisibility)
    Component.onCompleted: Qt.callLater(updateVisibility)

    /** Opens the proposal after the drop gesture has completed. */
    function updateVisibility() {
        if (offer.width && !visible)
            open()
        else if (!offer.width && visible)
            close()
    }

    contentItem: ColumnLayout {
        spacing: 10

        Label {
            Layout.fillWidth: true
            color: dialog.theme.text
            wrapMode: Text.Wrap
            text: dialog.offer.width
                ? qsTrId("editor.canvas.matchPrompt").arg(dialog.offer.width).arg(dialog.offer.height)
                    .arg((dialog.offer.fpsNum / dialog.offer.fpsDen).toLocaleString(Qt.locale(), "g", 5)) : ""
        }

        Flow {
            Layout.fillWidth: true
            spacing: 8

            AppButton {
                objectName: "keepCanvasButton"
                text: qsTrId("editor.canvas.keep")
                onClicked: {
                    if (dialog.store.answerCanvasOffer(false))
                        dialog.close()
                }
            }
            AppButton {
                objectName: "matchCanvasButton"
                text: qsTrId("editor.canvas.match")
                onClicked: {
                    if (dialog.store.answerCanvasOffer(true))
                        dialog.close()
                }
            }
        }
    }
}
