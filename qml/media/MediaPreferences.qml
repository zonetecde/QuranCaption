pragma ComponentBehavior: Bound
import QtQuick
import QtQuick.Controls
import QtQuick.Layouts
import "../components"

Page {
    id: prefs
    required property var theme
    required property var settings
    property var credentials
    property var segmentation
    required property string symbolFont
    required property bool mobile
    required property bool projectOpen
    required property var shortcuts
    property string section: "support"
    property string editing: ""
    readonly property bool compact: width < 680
    readonly property var sections: [
        {key: "support", label: qsTrId("prefs.support"), icon: "volunteer_activism"},
        {key: "integrations", label: qsTrId("media.source.integrations"), icon: "extension"},
        {key: "shortcuts", label: qsTrId("prefs.shortcuts"), icon: "keyboard"}
    ]
    objectName: "preferencesPage"
    visible: false
    anchors.fill: parent
    background: Rectangle { color: prefs.theme.bg }
    /** Opens the requested provider or the default Support page. @param {string} provider Integration ID. @returns {void} */
    function show(provider) {
        selectSection(provider ? "integrations" : "support")
        editing = provider.toLowerCase()
        visible = true
        forceActiveFocus()
    }
    /** Clears private input on every section change. @param {string} key Destination section. @returns {void} */
    function selectSection(key) {
        credentials?.cancel()
        editing = ""
        section = key
    }
    /** Returns to the previously active workspace. @returns {void} */
    function dismiss() {
        selectSection("support")
        visible = false
    }
    Shortcut { sequence: "Escape"; enabled: prefs.visible; onActivated: prefs.dismiss() }
    RowLayout {
        anchors.fill: parent
        spacing: 0
        Rectangle {
            Layout.fillHeight: true
            Layout.preferredWidth: prefs.compact ? (prefs.symbolFont ? 54 : 104) : 214
            color: prefs.theme.panel
            ColumnLayout {
                anchors { left: parent.left; right: parent.right; top: parent.top; margins: prefs.compact ? 4 : 12 }
                spacing: 6
                AppButton {
                    objectName: "preferencesBack"
                    Layout.fillWidth: true
                    flat: true
                    text: prefs.compact && prefs.symbolFont ? "arrow_back" : Accessible.name
                    font.family: prefs.compact ? prefs.symbolFont : ""
                    Accessible.name: prefs.projectOpen ? qsTrId("prefs.backEditor") : qsTrId("prefs.backLibrary")
                    onClicked: prefs.dismiss()
                }
                Repeater {
                    model: prefs.sections
                    AppButton {
                        id: nav
                        required property var modelData
                        objectName: "preferencesNav-" + modelData.key
                        Layout.fillWidth: true
                        visible: !prefs.mobile || modelData.key !== "shortcuts"
                        readonly property bool iconOnly: prefs.compact && Boolean(prefs.symbolFont)
                        flat: !highlighted
                        highlighted: prefs.section === modelData.key
                        text: iconOnly ? modelData.icon : modelData.label
                        horizontalPadding: prefs.compact ? 4 : 12
                        font.family: iconOnly ? prefs.symbolFont : ""
                        font.pixelSize: iconOnly ? 22 : 14
                        Accessible.name: modelData.label
                        ToolTip.text: modelData.label
                        ToolTip.visible: iconOnly && (hovered || visualFocus)
                        onClicked: prefs.selectSection(modelData.key)
                    }
                }
            }
        }
        ScrollView {
            id: scroll
            Layout.fillWidth: true
            Layout.fillHeight: true
            contentWidth: availableWidth
            clip: true
            ColumnLayout {
                width: Math.min(scroll.availableWidth, 850)
                x: Math.max(0, (scroll.availableWidth - width) / 2)
                spacing: 14
                readonly property int inset: prefs.compact ? 12 : 32
                Label {
                    Layout.topMargin: parent.inset
                    Layout.leftMargin: parent.inset
                    text: qsTrId("media.source.preferences")
                    font.pixelSize: 24
                    font.weight: Font.DemiBold
                    color: prefs.theme.text
                }
                Label {
                    Layout.leftMargin: parent.inset
                    text: prefs.sections.find(s => s.key === prefs.section).label
                    color: prefs.theme.secondaryText
                    font.pixelSize: 18
                }
                PreferencesSupport {
                    visible: prefs.section === "support"
                    Layout.fillWidth: true; Layout.margins: parent.inset; Layout.topMargin: 0
                    theme: prefs.theme
                }
                PreferencesIntegrations {
                    id: integrations
                    visible: prefs.section === "integrations"
                    Layout.fillWidth: true; Layout.margins: parent.inset; Layout.topMargin: 0
                    prefs: prefs
                }
                ColumnLayout {
                    visible: prefs.section === "shortcuts"
                    Layout.fillWidth: true; Layout.margins: parent.inset; Layout.topMargin: 0
                    Repeater {
                        model: prefs.shortcuts
                        RowLayout {
                            required property var modelData
                            Layout.fillWidth: true
                            Label { text: parent.modelData.label; Layout.fillWidth: true; color: prefs.theme.text }
                            Label { text: parent.modelData.key; color: prefs.theme.secondaryText }
                        }
                    }
                }
            }
        }
    }
}
