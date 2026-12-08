pragma ComponentBehavior: Bound

import QtQuick
import QtQuick.Controls

ToolButton {
    id: caption

    required property string symbol
    required property var theme
    required property int titleBarHeight
    width: 46
    height: caption.titleBarHeight
    padding: 0
    hoverEnabled: true

    background: Rectangle {
        color: caption.down ? caption.theme.line
            : caption.hovered || caption.visualFocus
                ? (caption.symbol === "close" ? Qt.darker(caption.theme.error, 1.7) : caption.theme.elevated)
                : "transparent"
    }

    contentItem: Canvas {
        readonly property string symbol: caption.symbol
        readonly property color ink: caption.theme.text
        onSymbolChanged: requestPaint()
        onInkChanged: requestPaint()

        onPaint: {
            const context = getContext("2d")
            const x = width / 2
            const y = height / 2
            context.clearRect(0, 0, width, height)
            context.strokeStyle = ink
            context.lineWidth = 1.25
            context.beginPath()
            if (symbol === "minimize") {
                context.moveTo(x - 5, y)
                context.lineTo(x + 5, y)
            } else if (symbol === "maximize") {
                context.rect(x - 4.5, y - 4.5, 9, 9)
            } else if (symbol === "restore") {
                context.rect(x - 5, y - 3, 8, 8)
                context.moveTo(x - 3, y - 3)
                context.lineTo(x - 3, y - 5)
                context.lineTo(x + 5, y - 5)
                context.lineTo(x + 5, y + 3)
                context.lineTo(x + 3, y + 3)
            } else {
                context.moveTo(x - 4.5, y - 4.5)
                context.lineTo(x + 4.5, y + 4.5)
                context.moveTo(x + 4.5, y - 4.5)
                context.lineTo(x - 4.5, y + 4.5)
            }
            context.stroke()
        }
    }
}
