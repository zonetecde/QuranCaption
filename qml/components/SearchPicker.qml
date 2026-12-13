pragma ComponentBehavior: Bound

import QtQuick
import QtQuick.Controls

Button {
    id: picker
    required property var theme
    required property var entries
    required property var selectedValue
    required property string prompt
    required property string emptyText
    property string searchPrompt: prompt
    property string fieldName: prompt
    property bool showHints: false
    readonly property alias searching: popup.visible
    readonly property var selected: entries.find(entry => entry.id === selectedValue)
    readonly property string query: normalize(search.text)
    readonly property var matches: query ? entries.filter(entry => normalize(entry.label).includes(query)) : entries
    signal picked(var value)

    /** @param {string} value Name or query. @returns {string} Text with V3 search separators removed. */
    function normalize(value) { return value.toLowerCase().replace(/[\s'.’-]/g, "") }
    /** @param {number} index Position in the filtered list. @returns {void} */
    function choose(index) {
        const entry = matches[index]
        if (entry) {
            popup.close()
            picked(entry.id)
        }
    }

    text: selected ? selected.label : prompt
    Accessible.role: Accessible.ComboBox
    Accessible.name: fieldName + " " + text
    Accessible.description: selected?.hint ?? ""
    leftPadding: 10
    contentItem: SearchPickerLabel {
        theme: picker.theme
        caption: picker.text
        hint: picker.selected?.hint ?? ""
        accentHint: picker.selected?.accentHint ?? false
        expandable: true
        reserveChevron: picker.showHints
    }
    background: Rectangle {
        color: picker.theme.surface
        border.color: picker.visualFocus || picker.hovered || popup.visible ? picker.theme.accent : picker.theme.line
        radius: 8
    }
    onClicked: popup.open()
    Keys.onDownPressed: popup.open()

    Popup {
        id: popup
        width: picker.width
        height: Math.min(search.height + Math.min(Math.max(1, results.count) * results.rowHeight, 240),
            picker.Window.height - 2 * margins)
        padding: 0
        margins: 4
        focus: true
        onAboutToShow: {
            search.clear()
            results.currentIndex = results.count ? 0 : -1
            results.positionViewAtBeginning()
        }
        onOpened: search.forceActiveFocus()
        background: Rectangle {
            radius: 8
            color: picker.theme.panel
            border.color: picker.theme.line
        }
        contentItem: Item {
            AppTextField {
                id: search
                objectName: picker.objectName + "Search"
                width: parent.width
                height: picker.height
                leftPadding: picker.leftPadding
                placeholderText: picker.searchPrompt
                Accessible.name: placeholderText
                background: Rectangle {
                    radius: 8
                    color: picker.theme.panel
                    border.width: 2
                    border.color: picker.theme.accent
                }
                color: picker.theme.text
                placeholderTextColor: picker.theme.muted
                Keys.onDownPressed: results.currentIndex = Math.min(results.count - 1, results.currentIndex + 1)
                Keys.onUpPressed: results.currentIndex = Math.max(results.count ? 0 : -1, results.currentIndex - 1)
                onAccepted: picker.choose(results.currentIndex)
            }
            ListView {
                id: results
                objectName: picker.objectName + "Results"
                readonly property int rowHeight: picker.showHints ? 48 : 40
                anchors { top: search.bottom; left: parent.left; right: parent.right; bottom: parent.bottom; margins: 1 }
                clip: true
                model: picker.matches
                onModelChanged: currentIndex = count ? 0 : -1
                highlightMoveDuration: 0
                ScrollBar.vertical: AppScrollBar { policy: size < 1 ? ScrollBar.AlwaysOn : ScrollBar.AlwaysOff }
                delegate: AppItemDelegate {
                    id: row
                    theme: picker.theme
                    required property int index
                    required property var modelData
                    width: results.width
                    height: results.rowHeight
                    leftPadding: picker.leftPadding
                    text: modelData.label
                    Accessible.description: modelData.hint ?? ""
                    contentItem: SearchPickerLabel {
                        theme: picker.theme
                        accentHint: row.modelData.accentHint ?? false
                        caption: row.text
                        hint: row.modelData.hint ?? ""
                    }
                    highlighted: hovered || ListView.isCurrentItem
                    palette.text: picker.theme.text
                    onClicked: picker.choose(index)
                }
                Label {
                    anchors.centerIn: parent
                    visible: results.count === 0
                    text: picker.emptyText
                    color: picker.theme.muted
                }
            }
        }
    }
}
