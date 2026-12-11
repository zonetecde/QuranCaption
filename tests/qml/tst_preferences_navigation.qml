pragma ComponentBehavior: Bound
import QtQuick
import QtTest
import "../../qml" as App

Item {
    App.Main {
        id: window
        width: 1440; height: 900
        store: QtObject {
            property var currentProject: ({})
            property var projects: []
            property string errorMessage
            property bool canUndo: false
            property bool canRedo: false
        }
        preview: QtObject {
            property string errorMessage
            property real positionUs: 6000000
            property real durationUs
            property bool playing
            /** Supplies a preview sink for the editor fixture. @param {var} sink @returns {void} */
            function setVideoSink(sink) {}
        }
        userSettings: QtObject {
            property bool pexelsSaved: false
            signal mediaKeysChanged()
            /** Reports the fixture connection. @param {string} provider @returns {bool} */
            function hasMediaKey(provider) { return provider === "pexels" && pexelsSaved }
        }
        segmentation: QtObject {
            property bool hasCloudToken: true
            property string stage: "idle"
            property bool localAvailable: true
            signal changed()
        }
        mediaSources: QtObject {
            property var visual: ListModel {
                property string status: ""
                property bool busy: false
                property bool more: false
                /** Provides the canvas orientation. @returns {string} */
                function orientation() { return "portrait" }
                /** Puts Pexels in the missing-key state. @param {string} provider @returns {void} */
                function search(provider) { status = provider === "pexels" ? "connect" : "" }
            }
            property var credentials: QtObject {
                property bool busy: false
                property string error: ""
                signal saved()
                /** Cancels the draft without changing a saved key. @returns {void} */
                function cancel() { error = "" }
                /** Simulates an authentication result. @param {string} provider @param {string} key @returns {void} */
                function verify(provider, key) {
                    if (key !== "accepted") { error = "Rejected"; return }
                    window.userSettings.pexelsSaved = provider === "pexels"
                    window.userSettings.mediaKeysChanged()
                    saved()
                }
                /** Clears the saved alignment token. @param {string} provider @returns {void} */
                function remove(provider) { if (provider === "huggingface") window.segmentation.hasCloudToken = false; saved() }
            }
        }
    }

    TestCase {
        name: "PreferencesNavigation"
        when: windowShown
        /** Finds a visible application control matching the given predicate. @param {Item} item @param {Function} match @returns {Item} */
        function control(item, match) {
            if (item.visible && match(item)) return item
            for (const child of item.children ?? []) {
                const result = control(child, match)
                if (result) return result
            }
            return null
        }
        /** Checks the default support page, shortcut navigation, back action and desktop caption positions. @returns {void} */
        function test_homeAndWindowChrome() {
            const gear = findChild(window, "preferencesButton"), prefs = findChild(window, "preferencesPage")
            mouseClick(gear)
            tryVerify(() => prefs.visible)
            compare(prefs.section, "support")
            verify(findChild(prefs, "donatePayPal").visible)
            mouseClick(findChild(prefs, "preferencesNav-shortcuts"))
            compare(prefs.section, "shortcuts")
            for (const command of prefs.shortcuts) verify(Boolean(command.key), command.label)
            mouseClick(findChild(prefs, "preferencesBack"))
            tryVerify(() => !prefs.visible)
            verify(findChild(window, "newProjectButton").visible)
            if (window.customTitleBar) {
                const close = findChild(window, "closeButton"), max = findChild(window, "maximizeButton")
                const min = findChild(window, "minimizeButton")
                compare(gear.mapToItem(null, gear.width, 0).x, min.mapToItem(null, 0, 0).x)
                compare(min.mapToItem(null, min.width, 0).x, max.mapToItem(null, 0, 0).x)
                compare(max.mapToItem(null, max.width, 0).x, close.mapToItem(null, 0, 0).x)
                verify(close.mapToItem(null, close.width, 0).x >= window.width - 6)
            }
        }
        /** Opens the actual source action, checks credential states, and returns to the same project and picker. @returns {void} */
        function test_sourceIntegrationAndReturn() {
            window.store.currentProject = {id: "open", title: "Test", initialWorkflow: "recitation", assets: [], tracks: [], clips: []}
            const prefs = findChild(window, "preferencesPage")
            const space = findChild(window, "mediaSourceWorkspace")
            tryVerify(() => findChild(space, "panelHeaderMenuButton")?.visible)
            const picker = findChild(space, "panelHeaderMenuButton")
            waitForRendering(picker)
            mouseClick(picker)
            tryVerify(() => findChild(picker, "panelOption-pexels")?.visible)
            mouseClick(findChild(picker, "panelOption-pexels"))
            tryCompare(window.mediaSources.visual, "status", "connect")
            const open = control(space, c => c.text === qsTrId("visual.configure"))
            verify(open !== null)
            waitForRendering(space)
            mouseClick(open)
            tryVerify(() => prefs.visible)
            compare(prefs.section, "integrations")
            compare(prefs.editing, "pexels")
            const draft = findChild(prefs, "draft-pexels"), save = findChild(prefs, "verify-pexels")
            compare(draft.echoMode, TextInput.Password)
            waitForRendering(prefs)
            draft.text = "invalid"
            mouseClick(save)
            compare(prefs.editing, "pexels")
            compare(window.mediaSources.credentials.error, "Rejected")
            verify(!window.userSettings.pexelsSaved)
            draft.text = "accepted"
            mouseClick(save)
            tryCompare(prefs, "editing", "")
            verify(window.userSettings.pexelsSaved)
            mouseClick(findChild(prefs, "manage-huggingface"))
            verify(findChild(prefs, "draft-huggingface").visible)
            mouseClick(findChild(prefs, "remove-huggingface"))
            verify(!window.segmentation.hasCloudToken)
            mouseClick(findChild(prefs, "preferencesBack"))
            tryVerify(() => !prefs.visible && space.visible)
            compare(picker.text, qsTrId("visual.pexels"))
            compare(window.store.currentProject.id, "open")
            compare(window.preview.positionUs, 6000000)
            window.store.currentProject = {}
        }
    }
}
