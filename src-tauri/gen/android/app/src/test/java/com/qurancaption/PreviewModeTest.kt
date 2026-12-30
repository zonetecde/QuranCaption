package com.qurancaption

import org.junit.Assert.assertEquals
import org.junit.Test

class PreviewModeTest {
    /** Cible les versions signalées sans étendre la règle à un modèle voisin. */
    @Test
    fun affectedModels() {
        for ((model, sdk) in listOf("CPH2239" to 29, "SM-A205F" to 30, "M2101K7BNY" to 31,
            "M2103K19G" to 33, "22101316UG" to 34, "itel A6610L" to 34)) {
            assertEquals(PreviewMode.LIGHT, PreviewMode.initial(model, sdk))
            assertEquals(PreviewMode.NORMAL, PreviewMode.initial(model, sdk + 1))
        }
        for (device in listOf("secret", "a32")) {
            assertEquals(PreviewMode.LIGHT, PreviewMode.initial("", 33, device))
            assertEquals(PreviewMode.NORMAL, PreviewMode.initial("", 32, device))
            assertEquals(PreviewMode.NORMAL, PreviewMode.initial("", 34, device))
        }
        assertEquals(PreviewMode.NORMAL, PreviewMode.initial("", 33, "a32x"))
        assertEquals(PreviewMode.NORMAL, PreviewMode.initial("2201123G", 35, "cupid"))
        assertEquals(PreviewMode.NORMAL, PreviewMode.initial("22101316G", 34))
        assertEquals(PreviewMode.NORMAL, PreviewMode.initial("SM-A205S", 30))
    }

    /** Chaque redémarrage avance au plus d'un niveau, sans réactiver Vulkan. */
    @Test
    fun progressiveRecovery() {
        for (signal in listOf(6, 7, 11)) {
            assertEquals(PreviewMode.LIGHT, PreviewMode.afterExit(PreviewMode.NORMAL, true, signal))
            assertEquals(PreviewMode.FULL, PreviewMode.afterExit(PreviewMode.LIGHT, true, signal))
            assertEquals(PreviewMode.FULL, PreviewMode.afterExit(PreviewMode.FULL, true, signal))
            assertEquals(PreviewMode.NORMAL, PreviewMode.afterExit(PreviewMode.NORMAL, false, signal))
        }
        assertEquals(PreviewMode.NORMAL, PreviewMode.afterExit(PreviewMode.NORMAL, true, 9))
    }
}
