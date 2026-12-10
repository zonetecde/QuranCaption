pragma ComponentBehavior: Bound

import QtQuick
import QtQuick.Controls
import "../TimelineGeometry.js" as TimelineGeometry

Item {
    id: strip
    required property var clipData
    required property var store
    required property var theme
    required property string quranFont
    required property real pixelsPerSecond
    readonly property var fragment: clipData.content
    readonly property var words: fragment.kind === "presetFormula" ? store.subtitleText(fragment).split(/\s+/)
        : store.quranPickerVerse(fragment.surah, fragment.ayah, fragment.corpusVersion).words || []
    clip: true

    Repeater {
        model: strip.clipData.words
        Label {
            required property var modelData
            objectName: "timedWord-" + modelData.unit
            x: TimelineGeometry.timeToPixels(modelData.startUs, strip.pixelsPerSecond)
            width: TimelineGeometry.timeToPixels(modelData.endUs - modelData.startUs, strip.pixelsPerSecond)
            height: strip.height
            text: strip.words[(strip.fragment.firstWord ?? 0) + modelData.unit] || ""
            color: strip.theme.text
            textFormat: Text.PlainText
            horizontalAlignment: Text.AlignHCenter
            verticalAlignment: Text.AlignVCenter
            font.pixelSize: 13
            font.family: strip.quranFont
            fontSizeMode: Text.VerticalFit
            minimumPixelSize: 8
            clip: true
            Accessible.role: Accessible.StaticText
            Accessible.name: qsTrId("segmentation.wordTime").arg(text)
                .arg((modelData.startUs / 1000000).toFixed(2)).arg((modelData.endUs / 1000000).toFixed(2))
            background: Rectangle {
                color: Qt.rgba(1, 1, 1, 0.12)
                border.color: Qt.rgba(1, 1, 1, 0.3)
                radius: 3
            }
        }
    }
}
