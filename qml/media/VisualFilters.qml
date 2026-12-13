pragma ComponentBehavior: Bound
import QtQuick
import QtQuick.Controls
import QtQuick.Layouts
import "../components"

ColumnLayout {
    id: root
    required property var theme
    required property var filters
    required property string orientation
    required property string mediaType
    property bool expanded: false
    signal changed(string key, var value)
    spacing: 8

    component Choice: AppComboBox {
        required property string field
        required property var options
        required property var fallback
        theme: root.theme
        model: options
        font.pixelSize: 12
        textRole: "label"
        valueRole: "value"
        currentIndex: options.findIndex(item => item.value === (root.filters[field] ?? fallback))
        Layout.fillWidth: true
        Layout.preferredWidth: 1
        onActivated: root.changed(field, currentValue)
    }

    RowLayout {
        Layout.fillWidth: true
        Choice {
            objectName: "visualMediaType"
            field: "type"
            fallback: root.mediaType
            Accessible.name: qsTrId("visual.type")
            options: [{value:"video", label:qsTrId("visual.videos")}, {value:"photo", label:qsTrId("visual.images")},
                      {value:"all", label:qsTrId("visual.allMedia")}]
        }
        Choice {
            field: "orientation"
            fallback: "auto"
            Accessible.name: qsTrId("visual.orientation")
            options: [{value:"auto", label:root.orientation === "all" ? qsTrId("visual.auto")
                        : qsTrId("visual.autoFormat").arg(qsTrId("visual." + root.orientation))},
                      {value:"all", label:qsTrId("visual.allFormats")}, {value:"portrait", label:qsTrId("visual.portrait")},
                      {value:"landscape", label:qsTrId("visual.landscape")}, {value:"square", label:qsTrId("visual.square")}]
        }
    }

    RowLayout {
        visible: root.expanded
        Layout.fillWidth: true
        Choice {
            field: "duration"
            fallback: "all"
            enabled: root.mediaType !== "photo"
            Accessible.name: qsTrId("visual.duration")
            options: [{value:"all", label:qsTrId("visual.anyDuration")}, {value:"short", label:qsTrId("visual.short")},
                      {value:"medium", label:qsTrId("visual.medium")}, {value:"long", label:qsTrId("visual.long")}]
        }
        Choice {
            field: "resolution"
            fallback: 0
            Accessible.name: qsTrId("visual.resolution")
            options: [{value:0, label:qsTrId("visual.anySize")}, {value:720, label:qsTrId("visual.atLeast").arg(720)},
                      {value:1080, label:qsTrId("visual.atLeast").arg(1080)}, {value:2160, label:qsTrId("visual.atLeast").arg(2160)}]
        }
    }

    AppButton {
        visible: root.expanded
        flat: true
        text: qsTrId("visual.reset")
        onClicked: root.changed("reset", true)
    }
}
