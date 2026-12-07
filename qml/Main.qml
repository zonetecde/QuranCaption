pragma ComponentBehavior: Bound

import QtQuick
import QtQuick.Controls
import QtQuick.Layouts
import "components"
import "editor"
import "export"
import "subtitles"

ApplicationWindow {
    id: window

    required property var store
    required property var preview
    property var timelineMedia: null
    property var videoExport: null
    property var subtitleFiles: null
    readonly property bool compact: width < 800
    readonly property bool mobile: Qt.platform.os === "android" || Qt.platform.os === "ios"
    readonly property bool customTitleBar: Qt.platform.os === "windows"
    readonly property int titleBarHeight: mobile ? 48 : 34
    readonly property bool projectOpen: Boolean(store.currentProject.id)
    readonly property AppTheme theme: AppTheme { }
    readonly property bool subtitleInputActive: Boolean((editorLoader.item as EditorView)?.subtitleInputActive)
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
        { label: qsTrId("project.status.none"), value: "notSet" },
        { label: qsTrId("project.status.toCaption"), value: "toCaption" },
        { label: qsTrId("project.status.toTranslate"), value: "toTranslate" },
        { label: qsTrId("project.status.toReview"), value: "toReview" },
        { label: qsTrId("project.status.toExport"), value: "toExport" },
        { label: qsTrId("project.status.exported"), value: "exported" }
    ]
    readonly property var matchingProjects: {
        const query = search.text.trim().toLocaleLowerCase()
        const status = statusFilter.currentValue
        return Array.from(store.projects).filter(project => (status === "all" || project.projectStatus === status)
            && project.title.toLocaleLowerCase().includes(query))
    }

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

    palette.window: theme.panel
    palette.base: theme.bg
    palette.alternateBase: theme.surface
    palette.windowText: theme.text
    palette.text: theme.text
    palette.button: theme.surface
    palette.buttonText: theme.text
    palette.highlight: theme.accent
    palette.highlightedText: theme.accentText
    palette.light: theme.elevated
    palette.mid: theme.line
    palette.midlight: theme.elevated
    palette.dark: theme.line
    palette.shadow: theme.shadow
    palette.placeholderText: theme.muted

    Component.onCompleted: {
        if (customTitleBar)
            Qt.styleHints.colorScheme = Qt.ColorScheme.Dark
    }

    component PrimaryButton: Button {
        highlighted: enabled
        palette.dark: window.theme.accent
        palette.brightText: window.theme.accentText
        palette.buttonText: window.theme.muted
    }

    component ReadableComboBox: ComboBox {
        // Basic highlights the popup row on a dark surface. Keep its label light.
        palette.highlightedText: window.theme.text
    }

    FontLoader {
        id: materialSymbols
        source: "qrc:/QuranCaption/assets/MaterialSymbolsOutlined-Regular.ttf"
    }

    Toast {
        id: errorToast
        objectName: "applicationErrorToast"
        theme: window.theme
        symbolFont: materialSymbols.status === FontLoader.Ready ? materialSymbols.name : ""
        icon: "error"
        accentColor: window.theme.error
        bottomOffset: creation.visible || exportDialog.visible ? 0
            : (editorLoader.item as EditorView)?.errorToastBottomOffset ?? 0
    }

    Connections {
        target: window.store

        /** Shows a failed project or timeline operation. */
        function onErrorMessageChanged() {
            errorToast.show(window.store.errorMessage)
        }
    }

    Connections {
        target: window.preview

        /** Shows a playback error without moving the editor layout. */
        function onErrorMessageChanged() {
            errorToast.show(window.preview.errorMessage)
        }
    }

    FontLoader {
        id: hafs
        objectName: "quranHafsFont"
        source: "qrc:/QuranCaption/assets/quran/Hafs.ttf"
    }

    component HistoryButton: ToolButton {
        id: history

        required property string symbol
        visible: window.projectOpen
        width: window.mobile ? 44 : 34
        height: window.titleBarHeight
        background: null

        contentItem: Label {
            text: materialSymbols.status === FontLoader.Ready ? history.symbol : ""
            font.family: materialSymbols.name
            font.pixelSize: window.mobile ? 20 : 18
            color: history.enabled ? window.theme.text : window.theme.muted
            horizontalAlignment: Text.AlignHCenter
            verticalAlignment: Text.AlignVCenter
        }
    }

    component CaptionButton: ToolButton {
        id: caption

        required property string symbol
        width: 46
        height: window.titleBarHeight
        padding: 0
        hoverEnabled: true

        background: Rectangle {
            color: caption.down ? window.theme.line
                : caption.hovered || caption.visualFocus
                    ? (caption.symbol === "close" ? Qt.darker(window.theme.error, 1.7) : window.theme.elevated)
                    : "transparent"
        }

        contentItem: Canvas {
            readonly property string symbol: caption.symbol
            readonly property color ink: window.theme.text
            onSymbolChanged: requestPaint()
            onInkChanged: requestPaint()

            onPaint: {
                const context = getContext("2d")
                const x = width / 2
                const y = height / 2
                context.clearRect(0, 0, width, height)
                context.strokeStyle = ink
                context.lineWidth = 1.25
                context.beginPath()
                if (symbol === "minimize") {
                    context.moveTo(x - 5, y)
                    context.lineTo(x + 5, y)
                } else if (symbol === "maximize") {
                    context.rect(x - 4.5, y - 4.5, 9, 9)
                } else if (symbol === "restore") {
                    context.rect(x - 5, y - 3, 8, 8)
                    context.moveTo(x - 3, y - 3)
                    context.lineTo(x - 3, y - 5)
                    context.lineTo(x + 5, y - 5)
                    context.lineTo(x + 5, y + 3)
                    context.lineTo(x + 3, y + 3)
                } else {
                    context.moveTo(x - 4.5, y - 4.5)
                    context.lineTo(x + 4.5, y + 4.5)
                    context.moveTo(x + 4.5, y - 4.5)
                    context.lineTo(x - 4.5, y + 4.5)
                }
                context.stroke()
            }
        }
    }

    /** Looks up a localized label for a stored value. */
    function labelFor(options, key) {
        const option = options.find(item => item.value === key)
        return option ? option.label : key
    }

    /** Opens the creation form with the default recitation workflow. */
    function beginProject() {
        projectTitle.clear()
        workflow.currentIndex = 0
        frame.currentIndex = 0
        projectStatus.currentIndex = 0
        creation.open()
    }

    /** Toggles between the normal window bounds and the maximized desktop state. */
    function toggleMaximized() {
        if (visibility === Window.Maximized)
            showNormal()
        else
            showMaximized()
    }

    Action {
        id: newProject
        text: qsTrId("project.new")
        onTriggered: window.beginProject()
    }

    Shortcut {
        id: newProjectShortcut
        sequences: [StandardKey.New]
        enabled: !creation.visible
        onActivated: newProject.trigger()
    }

    Action {
        id: openProjectLibrary
        text: qsTrId("project.library.open")
        enabled: window.projectOpen
        onTriggered: window.store.closeProject()
    }

    Shortcut {
        id: projectLibraryShortcut
        sequence: "Ctrl+H"
        enabled: openProjectLibrary.enabled && !creation.visible
        onActivated: openProjectLibrary.trigger()
    }

    Shortcut {
        sequences: [StandardKey.Undo]
        enabled: window.projectOpen && window.store.canUndo && !creation.visible && !window.subtitleInputActive
        onActivated: window.store.undo()
    }

    Shortcut {
        sequences: [StandardKey.Redo]
        enabled: window.projectOpen && window.store.canRedo && !creation.visible && !window.subtitleInputActive
        onActivated: window.store.redo()
    }

    menuBar: MenuBar {
        id: titleBar
        objectName: "projectTitleBar"
        spacing: 2

        background: Rectangle {
            implicitHeight: window.titleBarHeight
            color: window.theme.panel
        }

        contentItem: Item {
            implicitHeight: window.titleBarHeight

            ToolButton {
                id: libraryHome
                objectName: "projectLibraryHomeButton"
                action: openProjectLibrary
                text: qsTrId("app.name")
                width: Math.min(implicitWidth, Math.max(0, titleBar.width - titleActions.width - titleBar.spacing
                    - (captionControls.visible ? captionControls.width : 0)))
                height: window.titleBarHeight
                clip: true
                hoverEnabled: true
                font.weight: Font.DemiBold
                palette.buttonText: window.theme.text
                icon.source: "qrc:/QuranCaption/assets/quran-caption.png"
                icon.width: window.mobile ? 24 : 20
                icon.height: window.mobile ? 24 : 20
                icon.color: "transparent"

                background: Rectangle {
                    anchors.fill: parent
                    anchors.margins: 3
                    radius: 5
                    color: libraryHome.down ? window.theme.line
                        : libraryHome.hovered || libraryHome.visualFocus ? window.theme.elevated : "transparent"
                }
            }

            Row {
                id: titleActions
                anchors.left: libraryHome.right
                anchors.leftMargin: titleBar.spacing
                spacing: titleBar.spacing
                Repeater { model: titleBar.contentModel }
                HistoryButton {
                    objectName: "undoButton"
                    symbol: "undo"
                    enabled: window.store.canUndo
                    Accessible.name: qsTrId("edit.undo")
                    onClicked: window.store.undo()
                }
                HistoryButton {
                    objectName: "redoButton"
                    symbol: "redo"
                    enabled: window.store.canRedo
                    Accessible.name: qsTrId("edit.redo")
                    onClicked: window.store.redo()
                }
            }

            Item {
                anchors.left: titleActions.right
                anchors.right: captionControls.left
                height: window.titleBarHeight
                visible: window.customTitleBar

                DragHandler {
                    target: null
                    acceptedButtons: Qt.LeftButton
                    onActiveChanged: {
                        if (active)
                            window.startSystemMove()
                    }
                }

                TapHandler {
                    acceptedButtons: Qt.LeftButton
                    onDoubleTapped: window.toggleMaximized()
                }
            }

            Row {
                id: captionControls
                anchors.right: parent.right
                visible: window.customTitleBar

                CaptionButton {
                    objectName: "minimizeButton"
                    symbol: "minimize"
                    Accessible.name: qsTrId("window.minimize")
                    onClicked: window.showMinimized()
                }
                CaptionButton {
                    objectName: "maximizeButton"
                    symbol: window.visibility === Window.Maximized ? "restore" : "maximize"
                    Accessible.name: symbol === "restore" ? qsTrId("window.restore") : qsTrId("window.maximize")
                    onClicked: window.toggleMaximized()
                }
                CaptionButton {
                    objectName: "closeButton"
                    symbol: "close"
                    Accessible.name: qsTrId("window.close")
                    onClicked: window.close()
                }
            }
        }

        delegate: MenuBarItem {
            id: trigger
            objectName: "projectMenuButton"
            implicitHeight: window.titleBarHeight
            leftPadding: 12
            rightPadding: 12
            hoverEnabled: true

            contentItem: Label {
                text: trigger.text
                font: trigger.font
                color: trigger.highlighted || trigger.hovered ? window.theme.text : window.theme.secondaryText
                verticalAlignment: Text.AlignVCenter
            }

            background: Rectangle {
                anchors.fill: parent
                anchors.margins: 3
                radius: 5
                color: trigger.highlighted || trigger.hovered ? window.theme.elevated : "transparent"
            }
        }

        EditorMenu {
            id: projectMenu
            objectName: "projectMenu"
            title: qsTrId("project.menu.title")
            theme: window.theme

            EditorMenu.Command {
                action: newProject
                shortcutText: newProjectShortcut.nativeText
            }
            EditorMenu.Command {
                action: openProjectLibrary
                shortcutText: projectLibraryShortcut.nativeText
            }
        }

    }

    ExportDialog {
        id: exportDialog
        exporter: window.videoExport
        markedRange: (editorLoader.item as EditorView)?.exportRange ?? null
        theme: window.theme
        onErrorRequested: message => errorToast.show(message)
    }

    SubtitleFileDialog {
        id: subtitleFileDialog
        writer: window.subtitleFiles
        project: window.store.currentProject
        onImported: cues => window.store.importSubtitles(cues)
        onErrorRequested: message => errorToast.show(message)
    }

    ColumnLayout {
        visible: !window.projectOpen
        anchors.fill: parent
        anchors.margins: window.compact ? 16 : 32
        spacing: 16

        RowLayout {
            Layout.fillWidth: true
            Label {
                text: qsTrId("project.library.title")
                font.pixelSize: window.compact ? 23 : 32
                font.weight: Font.DemiBold
                Layout.fillWidth: true
            }
            PrimaryButton {
                objectName: "newProjectButton"
                action: newProject
                Layout.minimumHeight: 42
            }
        }

        GridLayout {
            columns: window.compact ? 1 : 2
            columnSpacing: 12
            rowSpacing: 8
            Layout.fillWidth: true

            TextField {
                id: search
                placeholderText: qsTrId("project.library.search")
                Accessible.name: placeholderText
                Layout.fillWidth: true
                Layout.maximumWidth: window.compact ? 10000 : 400
                Layout.minimumHeight: 39
            }

            ReadableComboBox {
                id: statusFilter
                objectName: "projectStatusFilter"
                textRole: "label"
                valueRole: "value"
                model: [{ label: qsTrId("project.status.all"), value: "all" }].concat(window.statuses)
                Accessible.name: qsTrId("project.status.filter")
                Layout.minimumHeight: 39
                Layout.fillWidth: window.compact
            }
        }

        GridView {
            id: library
            objectName: "projectsView"
            Layout.fillWidth: true
            Layout.fillHeight: true
            clip: true
            cellWidth: Math.floor(width / Math.max(1, Math.floor(width / 305)))
            cellHeight: 116
            model: window.matchingProjects
            ScrollBar.vertical: ScrollBar { }

            delegate: ItemDelegate {
                id: card
                required property var modelData
                objectName: "projectCard-" + modelData.id
                width: library.cellWidth - 10
                height: library.cellHeight - 10
                padding: 14
                Accessible.name: modelData.title
                onClicked: window.store.openProject(modelData.id)

                background: Rectangle {
                    color: card.hovered || card.activeFocus ? window.theme.elevated : window.theme.surface
                    border.color: card.activeFocus ? window.theme.accent : window.theme.line
                    radius: 5
                }

                contentItem: ColumnLayout {
                    spacing: 5
                    Label {
                        text: card.modelData.title
                        font.pixelSize: 17
                        font.weight: Font.DemiBold
                        elide: Text.ElideRight
                        Layout.fillWidth: true
                    }
                    Label {
                        text: window.labelFor(window.workflows, card.modelData.initialWorkflow)
                        color: window.theme.secondaryText
                        elide: Text.ElideRight
                        Layout.fillWidth: true
                    }
                    Label {
                        text: window.labelFor(window.statuses, card.modelData.projectStatus)
                        color: window.theme.accent
                    }
                }
            }

            Label {
                anchors.centerIn: parent
                width: Math.min(parent.width, 360)
                visible: library.count === 0
                text: window.store.projects.length === 0 ? qsTrId("project.library.empty")
                    : qsTrId("project.library.noMatches")
                color: window.theme.muted
                font.pixelSize: 15
                horizontalAlignment: Text.AlignHCenter
                wrapMode: Text.Wrap
            }
        }
    }

    Loader {
        id: editorLoader
        anchors.fill: parent
        active: window.projectOpen
        sourceComponent: EditorView {
            project: window.store.currentProject
            store: window.store
            preview: window.preview
            timelineMedia: window.timelineMedia
            symbolFont: materialSymbols.status === FontLoader.Ready ? materialSymbols.name : ""
            shortcutsEnabled: !creation.visible && !projectMenu.visible
                && !exportDialog.visible && !subtitleFileDialog.opened
            subtitleImportAvailable: Boolean(window.subtitleFiles && window.store.importSubtitles)
            videoExportAvailable: Boolean(window.videoExport)
            subtitleExportAvailable: subtitleFileDialog.available
            chapterExportAvailable: subtitleFileDialog.chaptersAvailable
            quranFont: hafs.status === FontLoader.Ready ? hafs.name : ""
            onSrtImportRequested: subtitleFileDialog.openImport()
            onErrorRequested: message => errorToast.show(message)
            onExportRequested: format => {
                if (format === "video")
                    exportDialog.open()
                else
                    subtitleFileDialog.openExport(format)
            }
            theme: window.theme
        }
    }

    Dialog {
        id: creation
        objectName: "projectCreationDialog"
        anchors.centerIn: parent
        width: Math.min(480, window.width - 24)
        modal: true
        title: qsTrId("project.new")
        onOpened: projectTitle.forceActiveFocus()

        Shortcut {
            sequences: ["Return", "Enter"]
            enabled: creation.opened && createButton.enabled
                && !workflow.popup.visible && !frame.popup.visible && !projectStatus.popup.visible
            onActivated: createButton.click()
        }

        contentItem: ScrollView {
            clip: true
            implicitHeight: Math.min(form.implicitHeight, window.height - 135)
            contentWidth: availableWidth

            ColumnLayout {
                id: form
                width: parent.width
                spacing: 7

                Label { text: qsTrId("project.field.name") }
                TextField {
                    id: projectTitle
                    objectName: "projectTitleInput"
                    Accessible.name: qsTrId("project.field.name")
                    Layout.fillWidth: true
                    Layout.minimumHeight: 38
                }

                Label { text: qsTrId("project.field.workflow") }
                ReadableComboBox {
                    id: workflow
                    objectName: "projectWorkflowCombo"
                    Accessible.name: qsTrId("project.field.workflow")
                    Layout.fillWidth: true
                    Layout.minimumHeight: 38
                    model: window.workflows
                    textRole: "label"
                    valueRole: "value"
                    onActivated: frame.currentIndex = currentValue === "recitation" ? 0 : 1
                }

                Label { text: qsTrId("project.field.format") }
                ReadableComboBox {
                    id: frame
                    objectName: "projectFormatCombo"
                    Accessible.name: qsTrId("project.field.format")
                    Layout.fillWidth: true
                    Layout.minimumHeight: 38
                    model: window.frames
                    textRole: "label"
                    valueRole: "value"
                }

                Label { text: qsTrId("project.field.status") }
                ReadableComboBox {
                    id: projectStatus
                    objectName: "projectStatusCombo"
                    Accessible.name: qsTrId("project.field.status")
                    Layout.fillWidth: true
                    Layout.minimumHeight: 38
                    model: window.statuses
                    textRole: "label"
                    valueRole: "value"
                }

            }
        }

        footer: DialogButtonBox {
            Button {
                objectName: "cancelProjectButton"
                text: qsTrId("common.cancel")
                DialogButtonBox.buttonRole: DialogButtonBox.RejectRole
                onClicked: creation.reject()
            }
            PrimaryButton {
                id: createButton
                objectName: "createProjectButton"
                text: qsTrId("project.create")
                enabled: projectTitle.text.trim().length > 0
                onClicked: {
                    if (window.store.createProject(projectTitle.text, workflow.currentValue,
                            frame.currentValue, projectStatus.currentValue))
                        creation.accept()
                }
            }
        }
    }
}
