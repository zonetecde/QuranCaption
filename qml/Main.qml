pragma ComponentBehavior: Bound
import QtQuick
import QtQuick.Controls
import "app"
import "components"
ApplicationWindow {
    id: window
    required property var store
    required property var preview
    property var timelineMedia: null
    property var videoExport: null
    property var subtitleFiles: null
    property var userSettings: null
    property var segmentation: null
    property var mediaSources: null
    readonly property bool compact: width < 800
    readonly property bool mobile: Qt.platform.os === "android" || Qt.platform.os === "ios"
    readonly property bool customTitleBar: Qt.platform.os === "windows"
    readonly property int titleBarHeight: mobile ? 48 : 40
    readonly property bool projectOpen: Boolean(store.currentProject.id)
    readonly property AppTheme theme: AppTheme { }
    // Live preview reads the same font files that the release embeds as resources.
    readonly property url uiAssets: Qt.resolvedUrl(".").toString().startsWith("file:")
        ? Qt.resolvedUrl("../assets/ui/") : "qrc:/QuranCaption/assets/ui/"
    readonly property string filledIcons: filledFont.status === FontLoader.Ready ? filledFont.name : chrome.symbolFont
    readonly property bool subtitleInputActive: editorHost.subtitleInputActive
    readonly property var workflows: [
        { label: qsTrId("project.workflow.recitation"), value: "recitation" },
        { label: qsTrId("project.workflow.captionVideo"), value: "captionVideo" }
    ]
    readonly property var frames: [
        { label: qsTrId("project.format.portrait"), value: "portrait" },
        { label: qsTrId("project.format.landscape"), value: "landscape" },
        { label: qsTrId("project.format.square"), value: "square" }
    ]
    readonly property var statuses: [
        { label: qsTrId("project.status.none"), value: "notSet", color: "#ffffff" },
        { label: qsTrId("project.status.toCaption"), value: "toCaption", color: "#ffea00" },
        { label: qsTrId("project.status.toTranslate"), value: "toTranslate", color: "#c97b14" },
        { label: qsTrId("project.status.toReview"), value: "toReview", color: "#00b3ff" },
        { label: qsTrId("project.status.toExport"), value: "toExport", color: "#e600ff" },
        { label: qsTrId("project.status.exported"), value: "exported", color: "#11ff00" }
    ]

    width: 1440
    height: 900
    minimumWidth: 320
    minimumHeight: 360
    // Keep the system's resizable border and let QML receive caption clicks as client input.
    flags: customTitleBar ? Qt.Window | Qt.CustomizeWindowHint | Qt.WindowSystemMenuHint
        | Qt.WindowMinimizeButtonHint | Qt.WindowMaximizeButtonHint | Qt.WindowCloseButtonHint : Qt.Window
    visible: true
    title: projectOpen ? qsTrId("app.projectWindowTitle").arg(store.currentProject.title) : qsTrId("app.name")
    color: theme.bg
    font.family: uiFont.status === FontLoader.Ready ? uiFont.name : Qt.application.font.family
    font.pixelSize: 14
    palette.window: theme.panel
    palette.base: theme.bg
    palette.alternateBase: theme.surface
    palette.windowText: theme.text
    palette.text: theme.text
    palette.button: theme.surface
    palette.buttonText: theme.secondaryText
    palette.brightText: theme.text
    palette.highlight: theme.accent
    palette.highlightedText: theme.accentText
    palette.light: theme.elevated
    palette.mid: theme.line
    palette.midlight: theme.muted
    palette.dark: theme.line
    palette.shadow: theme.shadow
    palette.placeholderText: theme.placeholder
    palette.link: theme.accent
    palette.toolTipBase: theme.panel
    palette.toolTipText: theme.text
    Component.onCompleted: {
        if (customTitleBar)
            Qt.styleHints.colorScheme = Qt.ColorScheme.Dark
    }

    FontLoader {
        id: materialSymbols
        source: "qrc:/QuranCaption/assets/MaterialSymbolsOutlined-Regular.ttf"
    }
    FontLoader { id: uiFont; source: window.uiAssets + "Inter.ttf" }
    FontLoader { id: filledFont; source: window.uiAssets + "material-icons.ttf" }
    FontLoader { id: outlinedFont; source: window.uiAssets + "material-icons-outlined.otf" }
    FontLoader { source: window.uiAssets + "IBMPlexMono-Regular.ttf" }

    ApplicationErrorToast {
        id: errorToast
        store: window.store
        preview: window.preview
        theme: window.theme
        symbolFont: chrome.symbolFont
        bottomOffset: creation.visible ? 0 : editorHost.errorToastBottomOffset
    }

    FontLoader {
        id: hafs
        objectName: "quranHafsFont"
        source: "qrc:/QuranCaption/assets/quran/Hafs.ttf"
    }
    /** Opens the creation form with the default recitation workflow. */
    function beginProject() { creation.begin() }
    /** Toggles between the normal window bounds and the maximized desktop state. */
    function toggleMaximized() {
        if (visibility === Window.Maximized)
            showNormal()
        else
            showMaximized()
    }

    menuBar: WindowChrome {
        id: chrome
        host: window
        symbolFont: outlinedFont.status === FontLoader.Ready ? outlinedFont.name
            : materialSymbols.status === FontLoader.Ready ? materialSymbols.name : ""
        creationVisible: creation.visible
        onNewProjectRequested: window.beginProject()
    }

    ProjectLibrary {
        visible: !window.projectOpen && !chrome.preferences.visible
        store: window.store
        theme: window.theme
        compact: window.compact
        workflows: window.workflows
        statuses: window.statuses
        newProjectAction: chrome.newProjectAction
    }

    ProjectEditorHost { id: editorHost
        visible: !chrome.preferences.visible
        anchors.fill: parent
        store: window.store
        preview: window.preview
        theme: window.theme
        timelineMedia: window.timelineMedia
        videoExport: window.videoExport
        subtitleFiles: window.subtitleFiles
        userSettings: window.userSettings
        segmentation: window.segmentation
        mediaSources: window.mediaSources
        onPreferencesRequested: provider => chrome.preferences.show(provider)
        onPropertiesRequested: chrome.properties.open()
        projectOpen: window.projectOpen
        mobile: window.mobile
        shortcutsEnabled: !creation.visible && !chrome.projectMenuVisible && !chrome.dialogOpen
        symbolFont: chrome.symbolFont
        quranFont: hafs.status === FontLoader.Ready ? hafs.name : ""
        onErrorRequested: message => errorToast.show(message)
    }
    ProjectCreationDialog {
        id: creation
        store: window.store
        theme: window.theme
        windowWidth: window.width
        windowHeight: window.height
        workflows: window.workflows
        frames: window.frames
        statuses: window.statuses
    }
}
