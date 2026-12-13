pragma ComponentBehavior: Bound

import QtQuick
import QtQuick.Controls
Rectangle {
    id: header
    required property var theme
    required property var store
    required property string trackId
    required property string trackName
    required property string kind
    required property int clipCount
    required property bool selected
    required property bool dropTarget
    property bool acceptsSource: false
    property bool draftTarget: false
    property bool outputEnabled: true
    property bool locked: false
    property string symbolFont
    property bool phonePortrait: false
    readonly property bool editing: nameInput.visible
    readonly property string trackSymbol: kind === "subtitle" ? "subtitles" : kind === "audio" ? "graphic_eq" : "movie"
    readonly property color kindColor: kind === "video" ? theme.timelineVideo
        : kind === "audio" ? theme.timelineAudio : theme.timelineSubtitle
    readonly property color hintColor: Qt.tint(theme.panel, Qt.rgba(kindColor.r, kindColor.g, kindColor.b, 0.18))
    readonly property bool canToggleOutput: Boolean(trackId) && typeof store.setTrackOutputEnabled === "function"
    readonly property string outputActionText: kind === "audio"
        ? (outputEnabled ? qsTrId("editor.timeline.muteTrack") : qsTrId("editor.timeline.unmuteTrack"))
        : (outputEnabled ? qsTrId("editor.timeline.hideTrack") : qsTrId("editor.timeline.showTrack"))
    signal selectedByUser()
    signal contextRequested(point scenePosition)
    signal renameStarted()
    objectName: "timelineTrack-" + trackId
    color: acceptsSource ? hintColor : selected || dropTarget ? theme.elevated : theme.panel
    gradient: Gradient {
        orientation: Gradient.Horizontal
        GradientStop {
            position: 0
            color: header.selected || header.acceptsSource || header.dropTarget ? header.color : header.theme.surface
        }
        GradientStop { position: 1; color: header.color }
    }
    border.color: selected || dropTarget ? theme.accent : draftTarget ? theme.subtitleTarget : acceptsSource ? kindColor : theme.line
    clip: true
    Accessible.role: trackId ? Accessible.Button : Accessible.StaticText
    Accessible.name: trackName
    Accessible.description: locked ? qsTrId("editor.timeline.lockedStatus")
        : outputEnabled ? "" : qsTrId("editor.timeline.outputDisabled")
    Accessible.onPressAction: header.selectedByUser()

    /** Toggles whether this track contributes to the monitor and export. */
    function toggleOutput() {
        if (canToggleOutput)
            store.setTrackOutputEnabled(trackId, !outputEnabled)
    }

    /** Opens the inline track-name editor and selects the existing label. */
    function beginRename() {
        if (!trackId)
            return
        renameStarted()
        nameInput.text = trackName
        nameInput.visible = true
        nameInput.forceActiveFocus()
        nameInput.selectAll()
    }

    Rectangle {
        x: 1
        y: 1
        width: 3
        height: parent.height - 2
        color: header.selected || header.draftTarget ? header.border.color : header.kindColor
        opacity: !header.acceptsSource && (!header.trackId || !header.outputEnabled) ? 0.36 : 1
    }
    Label {
        id: trackIcon
        anchors.left: parent.left
        anchors.leftMargin: 11
        anchors.verticalCenter: parent.verticalCenter
        visible: !header.phonePortrait && !header.editing && Boolean(header.symbolFont)
        text: header.trackSymbol
        font.family: header.symbolFont
        font.pixelSize: 16
        color: header.theme.secondaryText
        opacity: header.outputEnabled ? 0.8 : 0.5
        Accessible.ignored: true
    }
    Column {
        anchors.left: trackIcon.visible ? trackIcon.right : parent.left
        anchors.leftMargin: trackIcon.visible ? 8 : 10
        anchors.right: lockIcon.visible ? lockIcon.left : visibilityButton.visible ? visibilityButton.left : parent.right
        anchors.rightMargin: 4
        anchors.verticalCenter: parent.verticalCenter
        visible: !header.editing
        opacity: header.outputEnabled ? 1 : 0.56
        Label {
            width: parent.width
            text: header.phonePortrait && header.symbolFont ? header.trackSymbol : header.trackName
            font.family: header.phonePortrait && header.symbolFont ? header.symbolFont : Qt.application.font.family
            color: header.trackId ? header.theme.secondaryText : header.theme.muted
            font.pixelSize: header.phonePortrait && header.symbolFont ? 18 : 12
            font.weight: Font.Medium
            elide: Text.ElideRight
        }
        Label {
            text: qsTrId("editor.timeline.trackClipCount", header.clipCount)
            visible: Boolean(header.trackId) && !header.phonePortrait
            color: header.theme.muted
            font.pixelSize: 10
        }
    }
    MouseArea {
        anchors.fill: parent
        enabled: Boolean(header.trackId) && !header.editing
        acceptedButtons: Qt.LeftButton | Qt.RightButton
        onDoubleClicked: mouse => {
            if (mouse.button === Qt.LeftButton)
                header.beginRename()
        }
        onClicked: mouse => {
            if (mouse.button === Qt.RightButton)
                header.contextRequested(mapToItem(null, mouse.x, mouse.y))
            else
                header.selectedByUser()
        }
        onPressAndHold: mouse => {
            if (mouse.button === Qt.LeftButton)
                header.contextRequested(mapToItem(null, mouse.x, mouse.y))
        }
    }
    Label {
        id: lockIcon
        anchors.right: visibilityButton.left
        anchors.rightMargin: 4
        anchors.verticalCenter: parent.verticalCenter
        visible: header.locked && header.symbolFont.length > 0 && !nameInput.visible
        enabled: false
        text: "lock"
        font.family: header.symbolFont
        font.pixelSize: 13
        color: header.theme.muted
    }
    ToolButton {
        id: visibilityButton
        objectName: "trackVisibility-" + header.trackId
        anchors.right: parent.right
        anchors.rightMargin: 4
        anchors.verticalCenter: parent.verticalCenter
        width: 30
        height: 30
        padding: 0
        visible: Boolean(header.trackId) && !header.editing && !header.phonePortrait
        enabled: header.canToggleOutput
        focusPolicy: Qt.TabFocus
        text: header.symbolFont ? (header.outputEnabled ? "visibility" : "visibility_off")
            : (header.outputEnabled ? "◉" : "⊘")
        font.family: header.symbolFont
        font.pixelSize: 16
        Accessible.name: header.outputActionText
        ToolTip.visible: hovered
        ToolTip.text: header.outputActionText
        onClicked: header.toggleOutput()
    }

    TimelineTrackNameEditor {
        id: nameInput
        store: header.store
        trackId: header.trackId
    }
}
