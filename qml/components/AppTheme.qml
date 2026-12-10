import QtQuick

QtObject {
    // The default palette follows Quran Caption's Dark & Blue theme.
    readonly property color bg: "#0d1117"
    readonly property color panel: "#161b22"
    readonly property color surface: "#21262d"
    readonly property color elevated: Qt.lighter(surface, 1.2)
    readonly property color line: "#30363d"
    readonly property color text: "#ffffff"
    readonly property color secondaryText: "#c9d1d9"
    readonly property color muted: "#8b949e"
    readonly property color accent: "#58a6ff"
    readonly property color timelineVideo: accent
    readonly property color timelineAudio: "#83cdb3"
    readonly property color timelineSubtitle: "#c7a6df"
    readonly property color accentText: "#000000"
    readonly property color error: "#f85149"
    readonly property color subtitleStart: "#f2cc60"
    readonly property color subtitleTarget: "#e5a056"
    readonly property color shadow: "#000000"
    readonly property color monitorCanvas: "#090b0d"
    readonly property color playhead: error
}
