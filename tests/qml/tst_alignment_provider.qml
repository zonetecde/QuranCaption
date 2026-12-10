pragma ComponentBehavior: Bound
import QtQuick
import QtTest
import "../../qml/components"
import "../../qml/segmentation"

Item {
    id: screen
    width: 360
    height: 640

    SegmentationPanel {
        anchors.fill: parent
        id: dialog
        job: QtObject {
            readonly property bool localAvailable: true
            readonly property string stage: "idle"
            readonly property int conflictCount: 0
            signal changed()
            /** No pending operation when closing the provider chooser. @returns {void} */
            function cancel() {}
        }
        theme: AppTheme {}
        symbolFont: ""
        quranFont: ""
    }
    TestCase {
        name: "AlignmentProviderInfo"
        when: windowShown
        /** Shows each provider's own bubble on hover, keyboard focus or touch. @returns {void} */
        function test_providerInfo() {
            const cloud = findChild(dialog.contentItem, "cloudInfo")
            const local = findChild(dialog.contentItem, "localInfo")
            verify(cloud && local)
            waitForRendering(cloud)
            mouseMove(cloud)
            wait(500)
            verify(!cloud.bubble.opened)
            mouseMove(local)
            wait(600)
            verify(!local.bubble.opened && !cloud.bubble.opened)
            mouseMove(cloud)
            tryVerify(() => cloud.bubble.opened, 1800)
            verify(cloud.bubble.width > 100 && cloud.bubble.height > 20)
            compare(cloud.bubble.text, qsTrId("segmentation.cloudCredit"))
            mouseMove(screen, 1, screen.height - 1)
            tryCompare(cloud.bubble, "opened", false)
            mouseMove(local)
            tryVerify(() => local.bubble.opened && !cloud.bubble.opened)
            compare(local.bubble.text, Qt.platform.os === "android" ? qsTrId("segmentation.androidCredit")
                                                                   : qsTrId("segmentation.localCredit"))
            mouseMove(screen, 1, 1)
            tryCompare(local.bubble, "opened", false)
            local.forceActiveFocus(Qt.TabFocusReason)
            tryCompare(local.bubble, "opened", true)
            touchEvent(cloud).press(0).commit()
            touchEvent(cloud).release(0).commit()
            tryCompare(cloud.bubble, "opened", true)
            verify(!dialog.local)
        }
    }
}
