pragma ComponentBehavior: Bound

import QtQuick
import QtQuick.Controls
import "../../components"
import QtQuick.Layouts

ListView {
    id: markerList

    required property AppTheme theme
    required property bool mobile
    required property var formatTime
    required property string markerId
    signal markerChosen(var marker)

    readonly property int rowHeight: markerList.mobile ? 46 : 34
    visible: count > 0
    Layout.fillWidth: true
    Layout.preferredHeight: Math.min(count * rowHeight, 160)
    clip: true
    ScrollBar.vertical: AppScrollBar { }

    delegate: AppItemDelegate {
        theme: markerList.theme
        id: markerRow
        required property var modelData
        width: markerList.width
        height: markerList.rowHeight
        text: markerList.formatTime(modelData.timeUs, true) + "  " + modelData.name
        highlighted: modelData.id === markerList.markerId
        onClicked: markerList.markerChosen(modelData)
    }
}
