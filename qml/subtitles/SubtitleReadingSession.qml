pragma ComponentBehavior: Bound

import QtQuick
import QtCore

Item {
    id: session
    required property var editor
    readonly property string projectKey: editor.project?.id ?? ""
    property var options: ({})
    readonly property real rate: options.rate ?? 1
    readonly property bool showTranslation: options.translation ?? true
    readonly property bool showTransliteration: options.transliteration ?? false
    readonly property bool canBoost: editor.subtitleWorkspace && editor.shortcutsAvailable && editor.visible
        && Boolean(Window.window?.active)
    readonly property real effectiveRate: !editor.subtitleWorkspace ? 1
        : rate * (up.held || down.held ? 2 : 1)

    Settings {
        id: storage
        location: StandardPaths.writableLocation(StandardPaths.AppConfigLocation) + "/subtitle-editor.ini"
    }
    /** Loads local reading preferences for the open project. */
    function reload() {
        options = projectKey ? {
            rate: storage.value(projectKey + "/rate", 1),
            translation: storage.value(projectKey + "/translation", true),
            transliteration: storage.value(projectKey + "/transliteration", false)
        } : ({})
    }
    Component.onCompleted: reload()
    onProjectKeyChanged: if (storage) reload()

    /** @param {string} key Reading option. @param {var} value New value for this project. */
    function setOption(key, value) {
        options = Object.assign({}, options, { [key]: value })
        if (projectKey)
            storage.setValue(projectKey + "/" + key, value)
    }

    Binding {
        target: session.editor.preview && "playbackRate" in session.editor.preview ? session.editor.preview : null
        property: "playbackRate"
        value: session.effectiveRate
    }
    component BoostKey: Shortcut {
        property bool held: false
        enabled: session.canBoost
        autoRepeat: false
        onActivated: {
            if (!session.editor.activeFocus)
                session.editor.forceActiveFocus()
            held = true
        }
        onEnabledChanged: if (!enabled) held = false
    }
    BoostKey { id: up; sequence: "PgUp" }
    BoostKey { id: down; sequence: "PgDown" }
    Keys.onReleased: event => {
        if (!event.isAutoRepeat && (event.key === Qt.Key_PageUp || event.key === Qt.Key_PageDown)) {
            const shortcut = event.key === Qt.Key_PageUp ? up : down
            event.accepted = shortcut.held
            shortcut.held = false
        } else {
            event.accepted = false
        }
    }
}
