pragma ComponentBehavior: Bound
import QtQuick

QtObject {
    required property var editor
    required property var timeline

    /** @param {Object} source Bin asset or gallery result. @param {point} point Window coordinates.
     * @param {?Object} transfer Optional remote acquisition service. @returns {void} */
    function update(source, point, transfer = null) {
        editor.draggedAsset = source
        editor.dragPosition = editor.mapFromItem(null, point.x, point.y)
        timeline.previewAssetDrop(source, point, transfer)
    }

    /** @param {string|Object} source Bin ID or gallery result. @param {point} point Release coordinates.
     * @param {?Object} transfer Optional remote acquisition service. @returns {void} */
    function drop(source, point, transfer = null) {
        timeline.dropAsset(source, point, transfer)
        editor.draggedAsset = null
    }

    /** Releases the pointer preview without modifying the project. @returns {void} */
    function cancel() {
        timeline.cancelAssetDrop()
        editor.draggedAsset = null
    }
}
