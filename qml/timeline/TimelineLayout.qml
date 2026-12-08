pragma ComponentBehavior: Bound

import QtQuick
import QtQuick.Layouts

ColumnLayout {
    id: layout
    required property var view
    required property TimelineData dataModel
    required property TimelineSelection selection
    required property TimelineInteraction interaction
    required property TimelineContextMenus contextMenus

    property alias toolbar: toolbar
    property alias timeline: timeline
    property alias snapEnabled: toolbar.snapEnabled
    property alias zoomLevel: timeline.zoomLevel
    property alias rangeInUs: toolbar.rangeInUs
    property alias rangeOutUs: toolbar.rangeOutUs

    anchors.fill: parent
    anchors.margins: 1
    spacing: 0
    readonly property real starterHeight: timeline.starterHeight > 0
        ? toolbar.implicitHeight + timeline.starterHeight + 2 * anchors.margins : 0

    TimelineToolbar {
        id: toolbar
        timelineTheme: layout.view.theme
        dataModel: layout.dataModel
        preview: layout.view.preview
        store: layout.view.store
        navigationShortcutsEnabled: layout.view.navigationShortcutsEnabled
        viewport: timeline
        symbolFont: layout.view.symbolFont
        phonePortrait: layout.view.phonePortrait
        phoneCaptions: layout.view.phoneCaptions
        snapEnabled: true
    }

    TimelineViewport {
        id: timeline
        store: layout.view.store
        preview: layout.view.preview
        theme: layout.view.theme
        compact: layout.view.compact
        phonePortrait: layout.view.phonePortrait
        hideVideoTracks: layout.view.phoneCaptions && !toolbar.showCaptionVideo
        symbolFont: layout.view.symbolFont
        timelineMedia: layout.view.timelineMedia
        nextSubtitleStartUs: layout.view.nextSubtitleStartUs
        rangeInUs: toolbar.rangeInUs
        rangeOutUs: toolbar.rangeOutUs
        dataModel: layout.dataModel
        selection: layout.selection
        interaction: layout.interaction
        contextMenus: layout.contextMenus
        onRenameStarted: header => layout.view.activeTrackHeader = header
        onFocusRequested: layout.view.forceActiveFocus(Qt.MouseFocusReason)
    }
}
