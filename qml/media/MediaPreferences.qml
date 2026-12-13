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
    background: Rectangle { color: prefs.theme.panel }
    header: Pane {
        horizontalPadding: prefs.compact ? 12 : 24
        verticalPadding: prefs.compact ? 10 : 20
        background: Rectangle {
            color: prefs.theme.panel
            Rectangle { anchors.bottom: parent.bottom; width: parent.width; height: 1; color: prefs.theme.line }
        }
        contentItem: RowLayout {
            spacing: 16
            Rectangle {
                visible: !!prefs.symbolFont
                implicitWidth: prefs.compact ? 36 : 48
                implicitHeight: implicitWidth
                radius: width / 2
                color: prefs.theme.accent
                Label {
                    anchors.centerIn: parent
                    text: "settings"
                    font.family: prefs.symbolFont
                    font.pixelSize: 22
                    color: prefs.theme.accentText
                }
            }
            Label {
                Layout.fillWidth: true
                text: qsTrId("media.source.preferences")
                color: prefs.theme.text
                font.pixelSize: 20
                font.weight: Font.DemiBold
            }
        }
    }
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
            Layout.preferredWidth: prefs.compact ? (prefs.symbolFont ? 54 : 104) : 220
            color: prefs.theme.bg
            Rectangle { anchors.right: parent.right; width: 1; height: parent.height; color: prefs.theme.line }
            ColumnLayout {
                anchors { left: parent.left; right: parent.right; top: parent.top; margins: prefs.compact ? 4 : 12 }
                spacing: 8
                AppButton {
                    objectName: "preferencesBack"
                    Layout.fillWidth: true
                    flat: true
                    text: prefs.compact && prefs.symbolFont ? "arrow_back" : Accessible.name
                    font.family: prefs.compact && prefs.symbolFont ? prefs.symbolFont : prefs.font.family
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
                        flat: true
                        text: modelData.label
                        horizontalPadding: prefs.compact ? 4 : 12
                        background: Rectangle {
                            radius: 8
                            color: nav.hovered || prefs.section === nav.modelData.key ? prefs.theme.surface : "transparent"
                            border.color: nav.visualFocus ? prefs.theme.accent : "transparent"
                        }
                        contentItem: RowLayout {
                            spacing: 12
                            Label {
                                visible: !!prefs.symbolFont
                                Layout.fillWidth: nav.iconOnly
                                horizontalAlignment: Text.AlignHCenter
                                text: nav.modelData.icon
                                font.family: prefs.symbolFont
                                font.pixelSize: 20
                                color: prefs.theme.success
                            }
                            Label {
                                Layout.fillWidth: true
                                visible: !nav.iconOnly
                                text: nav.text
                                color: prefs.section === nav.modelData.key ? prefs.theme.text : prefs.theme.secondaryText
                                font.pixelSize: 14
                                elide: Text.ElideRight
                            }
                        }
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
                spacing: 16
                readonly property int inset: prefs.compact ? 12 : 24
                Label {
                    Layout.topMargin: parent.inset
                    Layout.leftMargin: parent.inset
                    text: prefs.sections.find(s => s.key === prefs.section).label
                    color: prefs.theme.text
                    font.pixelSize: 18
                    font.weight: Font.Medium
                }
                PreferencesSupport {
                    visible: prefs.section === "support"
                    Layout.fillWidth: true; Layout.margins: parent.inset; Layout.topMargin: 0
                    theme: prefs.theme
                    symbolFont: prefs.symbolFont
                }
                PreferencesIntegrations {
                    id: integrations
                    visible: prefs.section === "integrations"
                    Layout.fillWidth: true; Layout.margins: parent.inset; Layout.topMargin: 0
                    prefs: prefs
                }
                Frame {
                    visible: prefs.section === "shortcuts"
                    Layout.fillWidth: true; Layout.margins: parent.inset; Layout.topMargin: 0
                    padding: 12
                    background: Rectangle { radius: 12; color: prefs.theme.bg; border.color: prefs.theme.line }
                    contentItem: ColumnLayout {
                        spacing: 12
                        Repeater {
                            model: prefs.shortcuts
                            RowLayout {
                                required property var modelData
                                Layout.fillWidth: true
                                Label { text: parent.modelData.label; Layout.fillWidth: true; color: prefs.theme.text; wrapMode: Text.Wrap }
                                Label {
                                    text: parent.modelData.key
                                    color: prefs.theme.text
                                    font.pixelSize: 12
                                    padding: 4
                                    leftPadding: 8
                                    rightPadding: 8
                                    background: Rectangle { radius: 6; color: prefs.theme.surface; border.color: prefs.theme.line }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}
