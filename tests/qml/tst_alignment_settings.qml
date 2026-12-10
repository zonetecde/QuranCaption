pragma ComponentBehavior: Bound
import QtQuick
import QtTest
import "../../qml/components"
import "../../qml/segmentation"

Item {
    width: 540; height: 600
    QtObject {
        id: session
        property string saved: ""
        readonly property bool hasCloudToken: saved.length > 0
        signal cloudTokenSaved()
        /** Records the committed test token. @param {string} value @returns {void} */
        function saveCloudToken(value) { saved = value; cloudTokenSaved() }
    }
    AlignmentSettingsPanel {
        id: panel
        width: parent.width
        local: false
        theme: AppTheme {}
        job: session
        symbolFont: ""
    }
    TestCase {
        name: "AlignmentChoices"
        when: windowShown
        /** Checks that an outside click commits a typed offset and releases focus. @returns {void} */
        function test_offsetFocus() {
            const earlier = findChild(panel, "startEarlier"), later = findChild(panel, "endLater")
            mouseClick(earlier)
            verify(earlier.contentItem.activeFocus)
            earlier.contentItem.selectAll()
            keyClick(Qt.Key_2)
            keyClick(Qt.Key_5)
            mouseClick(panel.parent, 10, panel.parent.height - 5)
            verify(!earlier.activeFocus)
            compare(earlier.value, 25)
            mouseClick(earlier)
            mouseClick(later)
            verify(later.contentItem.activeFocus)
            earlier.value = 100
        }

        /** Checks the full-width section order at desktop and mobile widths. @returns {void} */
        function test_responsiveWidth() {
            panel.local = false
            const model = findChild(panel, "model-0"), earlier = findChild(panel, "startEarlier")
            for (const width of [1000, 320]) {
                panel.width = width
                tryVerify(() => earlier.mapToItem(panel, 0, 0).y > model.mapToItem(panel, 0, model.height).y + 16
                    && Math.abs(earlier.mapToItem(panel, 0, 0).x - model.mapToItem(panel, 0, 0).x) < 2
                    && earlier.width > width * 0.4)
            }
        }

        /** Exercises the same buttons, token and editable boundaries used for a real request. */
        function test_options() {
            compare(panel.options.startEarlierMs, 100)
            compare(panel.options.endLaterMs, 200)
            compare(panel.options.keepVisible, false)
            mouseClick(findChild(panel, "model-1"))
            mouseClick(findChild(panel, "device-1"))
            mouseClick(findChild(panel, "keepVisible"))
            mouseClick(findChild(panel, "tokenToggle"))
            const token = findChild(panel, "hfToken")
            const save = findChild(panel, "saveToken")
            const guide = findChild(panel, "tokenGuide")
            verify(guide.visible && guide.text.includes("preset=read-only"))
            verify(token.visible)
            verify(!save.enabled)
            token.text = " hf_testFirst "
            compare(session.saved, "")
            mouseClick(save)
            compare(session.saved, "hf_testFirst")
            verify(!token.visible && !guide.visible && findChild(panel, "savedTokenBadge").visible)
            mouseClick(findChild(panel, "replaceToken"))
            compare(token.text, "")
            token.text = "hf_testReplacement"
            mouseClick(findChild(panel, "tokenToggle"))
            compare(session.saved, "hf_testFirst")
            mouseClick(findChild(panel, "replaceToken"))
            compare(token.text, "")
            token.text = "hf_testReplacement"
            keyClick(Qt.Key_Return)
            compare(session.saved, "hf_testReplacement")
            findChild(panel, "startEarlier").value = 30
            findChild(panel, "endLater").value = 400
            compare(panel.options, {model: "Large", device: "CPU", startEarlierMs: 30,
                endLaterMs: 400, keepVisible: true})
            panel.local = true
            verify(!token.visible)
            verify(!findChild(panel, "savedTokenBadge").visible)
        }
    }
}
