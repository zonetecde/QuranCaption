pragma ComponentBehavior: Bound

import QtQuick

Item {
    id: session
    required property var editor
    property var options: editor.userSettings?.readingOptions ?? ({})
    readonly property real rate: options.rate ?? 1
    readonly property bool showTranslation: options.translation ?? true
    readonly property bool showTransliteration: options.transliteration ?? false
    readonly property bool canBoost: editor.subtitleWorkspace && editor.shortcutsAvailable && editor.visible
        && Boolean(Window.window?.active)
    readonly property real effectiveRate: !editor.subtitleWorkspace ? 1
        : rate * (up.held || down.held ? 2 : 1)

    /** @param {string} key Reading option. @param {var} value New value shared across projects. */
    function setOption(key, value) {
        if (editor.userSettings) {
            if (!editor.userSettings.setReadingOption(key, value))
                editor.errorRequested(qsTrId("settings.writeError"))
        } else {
            options = Object.assign({}, options, { [key]: value })
        }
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
