pragma ComponentBehavior: Bound
import QtQuick
import QtQuick.Controls

Item {
    id: label
    required property AppTheme theme
    required property string caption
    property string hint
    property bool accentHint
    property bool expandable
    property bool reserveChevron
    implicitHeight: lines.implicitHeight

    Column {
        id: lines
        anchors { left: parent.left; right: parent.right; verticalCenter: parent.verticalCenter }
        anchors.rightMargin: label.reserveChevron ? arrow.implicitWidth + 4 : 0
        spacing: 2
        Label {
            id: title
            width: parent.width
            text: label.caption
            elide: Text.ElideRight
            color: label.theme.text
        }
        Label {
            visible: text.length > 0
            width: parent.width
            text: label.hint
            color: label.accentHint ? label.theme.accent : label.theme.muted
            font.pixelSize: 12
            elide: Text.ElideRight
        }
    }
    Label {
        id: arrow
        anchors { right: parent.right; verticalCenter: parent.verticalCenter }
        visible: label.expandable && (label.reserveChevron || title.implicitWidth + width + 4 <= label.width)
        readonly property string symbolFont: ApplicationWindow.window?.menuBar?.symbolFont ?? ""
        text: symbolFont ? "expand_more" : "▾"
        font.family: symbolFont || Qt.application.font.family
        font.pixelSize: 18
        color: label.theme.secondaryText
        Accessible.ignored: true
    }
}
