pragma ComponentBehavior: Bound

import QtQuick
import "../components"

Toast {
    id: errorToast

    required property var store
    required property var preview
    objectName: "applicationErrorToast"
    icon: "error"
    accentColor: theme.error

    Connections {
        target: errorToast.store

        /** Shows a failed project or timeline operation. */
        function onErrorMessageChanged() {
            errorToast.show(errorToast.store.errorMessage)
        }
    }

    Connections {
        target: errorToast.preview

        /** Shows a playback error without moving the editor layout. */
        function onErrorMessageChanged() {
            errorToast.show(errorToast.preview.errorMessage)
        }
    }
}
