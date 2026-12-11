pragma ComponentBehavior: Bound

import QtQuick
import QtQuick.Controls

Item {
    id: controls
    required property var chrome

    component HistoryButton: ToolButton {
        id: history

        required property string symbol
        visible: controls.chrome.host.projectOpen
        width: controls.chrome.host.mobile ? 44 : 34
        height: controls.chrome.host.titleBarHeight
        background: null

        contentItem: Label {
            text: controls.chrome.symbolFont ? history.symbol : ""
            font.family: controls.chrome.symbolFont
            font.pixelSize: controls.chrome.host.mobile ? 20 : 18
            color: history.enabled ? controls.chrome.host.theme.text : controls.chrome.host.theme.muted
            horizontalAlignment: Text.AlignHCenter
            verticalAlignment: Text.AlignVCenter
        }
    }

    readonly property real titleSpace: width - 2 * (Math.max(titleActions.x + titleActions.width,
        captionControls.visible ? captionControls.width : 0) + 8)
    readonly property bool stackedTitle: chrome.host.projectOpen && titleSpace < 80
    implicitHeight: chrome.host.titleBarHeight + (stackedTitle ? projectTitle.implicitHeight + 6 : 0)

    Label {
        id: projectTitle
        objectName: "chromeProjectTitle"
        visible: controls.chrome.host.projectOpen
        text: controls.chrome.host.store.currentProject.title ?? ""
        anchors.horizontalCenter: parent.horizontalCenter
        y: controls.stackedTitle ? controls.chrome.host.titleBarHeight : 0
        height: controls.stackedTitle ? implicitHeight : controls.chrome.host.titleBarHeight
        width: Math.max(0, controls.stackedTitle ? parent.width - 16 : controls.titleSpace)
        horizontalAlignment: Text.AlignHCenter
        verticalAlignment: Text.AlignVCenter
        font.weight: Font.DemiBold
        color: controls.chrome.host.theme.secondaryText
        elide: Text.ElideMiddle
    }

    ToolButton {
        id: libraryHome
        objectName: "projectLibraryHomeButton"
        action: controls.chrome.libraryAction
        text: qsTrId("app.name")
        width: Math.min(implicitWidth, Math.max(0, controls.chrome.width - titleActions.width - controls.chrome.spacing
            - (captionControls.visible ? captionControls.width : 0)))
        height: controls.chrome.host.titleBarHeight
        clip: true
        hoverEnabled: true
        font.weight: Font.DemiBold
        palette.buttonText: controls.chrome.host.theme.text
        icon.source: "qrc:/QuranCaption/assets/quran-caption.png"
        icon.width: controls.chrome.host.mobile ? 24 : 20
        icon.height: controls.chrome.host.mobile ? 24 : 20
        icon.color: "transparent"

        background: Rectangle {
            anchors.fill: parent
            anchors.margins: 3
            radius: 5
            color: libraryHome.down ? controls.chrome.host.theme.line
                : libraryHome.hovered || libraryHome.visualFocus ? controls.chrome.host.theme.elevated : "transparent"
        }
    }

    Row {
        id: titleActions
        anchors.left: libraryHome.right
        anchors.leftMargin: controls.chrome.spacing
        spacing: controls.chrome.spacing
        Repeater { model: controls.chrome.contentModel }
        HistoryButton {
            objectName: "undoButton"
            symbol: "undo"
            enabled: controls.chrome.host.store.canUndo
            Accessible.name: qsTrId("edit.undo")
            onClicked: controls.chrome.host.store.undo()
        }
        HistoryButton {
            objectName: "redoButton"
            symbol: "redo"
            enabled: controls.chrome.host.store.canRedo
            Accessible.name: qsTrId("edit.redo")
            onClicked: controls.chrome.host.store.redo()
        }
    }

    Item {
        anchors.left: titleActions.right
        anchors.right: captionControls.left
        height: controls.chrome.host.titleBarHeight
        visible: controls.chrome.host.customTitleBar

        DragHandler {
            target: null
            acceptedButtons: Qt.LeftButton
            onActiveChanged: {
                if (active)
                    controls.chrome.host.startSystemMove()
            }
        }

        TapHandler {
            acceptedButtons: Qt.LeftButton
            onDoubleTapped: controls.chrome.host.toggleMaximized()
        }
    }

    Row {
        id: captionControls
        anchors.right: parent.right
        visible: controls.chrome.host.customTitleBar

        WindowCaptionButton {
            theme: controls.chrome.host.theme
            titleBarHeight: controls.chrome.host.titleBarHeight
            objectName: "minimizeButton"
            symbol: "minimize"
            Accessible.name: qsTrId("window.minimize")
            onClicked: controls.chrome.host.showMinimized()
        }
        WindowCaptionButton {
            theme: controls.chrome.host.theme
            titleBarHeight: controls.chrome.host.titleBarHeight
            objectName: "maximizeButton"
            symbol: controls.chrome.host.visibility === Window.Maximized ? "restore" : "maximize"
            Accessible.name: symbol === "restore" ? qsTrId("window.restore") : qsTrId("window.maximize")
            onClicked: controls.chrome.host.toggleMaximized()
        }
        WindowCaptionButton {
            theme: controls.chrome.host.theme
            titleBarHeight: controls.chrome.host.titleBarHeight
            objectName: "closeButton"
            symbol: "close"
            Accessible.name: qsTrId("window.close")
            onClicked: controls.chrome.host.close()
        }
    }
}
