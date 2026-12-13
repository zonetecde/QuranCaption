pragma ComponentBehavior: Bound

import QtQuick
import QtQuick.Controls
import QtQuick.Layouts
import "../../components"

AppDialog {
    id: editor

    required property var store
    required property AppTheme theme
    required property var markers
    required property var formatTime
    required property bool mobile
    signal seekRequested(real timeUs)
    parent: Overlay.overlay
    anchors.centerIn: parent
    modal: true
    width: Math.min(390, parent.width - 24)
    title: qsTrId("editor.timeline.markers")

    property string markerId
    property real timeUs

    onOpened: {
        nameField.forceActiveFocus()
        nameField.selectAll()
    }

    /**
     * Opens an existing marker or starts a draft for an unmarked time.
     * @param {string} id Existing marker ID, or an empty string.
     * @param {number} time Project time in microseconds.
     * @param {string} name Existing label, or an empty string.
     */
    function setDraft(id, time, name) {
        markerId = id
        timeUs = time
        nameField.text = name
    }

    /**
     * Prepares the editor for the marker at the playhead, or starts an empty draft.
     * @param {number} positionUs Project time in microseconds.
     */
    function openAt(positionUs) {
        const time = Math.round(positionUs)
        const current = markers.find(marker => marker.timeUs === time)
        setDraft(current?.id || "", time, current?.name || "")
        open()
    }

    /** Saves the draft and keeps the editor open if persistence fails. */
    function save() {
        if (!saveButton.enabled)
            return
        if (editor.store.saveMarker(markerId, timeUs, nameField.text))
            close()
    }

    contentItem: ColumnLayout {
        spacing: 8

        MarkerList {
            theme: editor.theme
            mobile: editor.mobile
            model: editor.markers
            formatTime: editor.formatTime
            markerId: editor.markerId
            onMarkerChosen: marker => {
                editor.seekRequested(marker.timeUs)
                editor.setDraft(marker.id, marker.timeUs, marker.name)
            }
        }

        Label {
            text: editor.formatTime(editor.timeUs, true)
            color: editor.theme.muted
            font.family: editor.theme.monoFamily
        }
        AppTextField {
            id: nameField
            objectName: "timelineMarkerName"
            Layout.fillWidth: true
            placeholderText: qsTrId("editor.timeline.markerName")
            Accessible.name: placeholderText
            selectByMouse: true
            onAccepted: editor.save()
        }
        Flow {
            Layout.fillWidth: true
            spacing: 6
            AppButton {
                objectName: "timelineMarkerRemove"
                visible: Boolean(editor.markerId)
                text: qsTrId("editor.timeline.removeMarker")
                onClicked: {
                    if (editor.store.removeMarker(editor.markerId))
                        editor.close()
                }
            }
            AppButton {
                text: qsTrId("common.cancel")
                onClicked: editor.close()
            }
            AppButton {
                id: saveButton
                objectName: "timelineMarkerSave"
                highlighted: true
                text: qsTrId("editor.timeline.saveMarker")
                enabled: nameField.text.trim().length > 0
                onClicked: editor.save()
            }
        }
    }
}
