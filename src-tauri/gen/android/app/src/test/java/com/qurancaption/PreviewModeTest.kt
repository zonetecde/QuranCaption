package com.qurancaption

import org.junit.Assert.assertEquals
import org.junit.Test

class PreviewModeTest {
    private val bundled = CompatibilityRules.parse(
        java.io.File("src/main/res/raw/android_compatibility.json").readText()
    )

    /** Les tests exercent directement les règles livrées avec l'application. */
    private fun resolve(model: String, sdk: Int, device: String = "") =
        CompatibilityRules.resolve(bundled, null, DeviceProfile(model, sdk, device), 99, 0)

    /** Cible les versions signalées sans étendre la règle à un modèle voisin. */
    @Test
    fun affectedModels() {
        for ((model, sdk) in listOf("CPH2239" to 29, "SM-A205F" to 30, "M2101K7BNY" to 31,
            "M2103K19G" to 33, "22101316UG" to 34, "itel A6610L" to 34, "Infinix X6515" to 31)) {
            assertEquals(PreviewMode.LIGHT, resolve(model, sdk).mode)
            assertEquals(PreviewMode.NORMAL, resolve(model, sdk + 1).mode)
        }
        for (device in listOf("secret", "a32")) {
            assertEquals(PreviewMode.LIGHT, resolve("", 33, device).mode)
            assertEquals(PreviewMode.NORMAL, resolve("", 32, device).mode)
            assertEquals(PreviewMode.NORMAL, resolve("", 34, device).mode)
        }
        assertEquals(PreviewMode.NORMAL, resolve("", 33, "a32x").mode)
        assertEquals(PreviewMode.NORMAL, resolve("2201123G", 35, "cupid").mode)
        assertEquals(PreviewMode.NORMAL, resolve("22101316G", 34).mode)
        assertEquals(PreviewMode.NORMAL, resolve("SM-A205S", 30).mode)
        assertEquals(PreviewMode.FULL, resolve("SM-T509", 31).mode)
        assertEquals(PreviewMode.NORMAL, resolve("SM-T509", 33).mode)
        assertEquals(true, resolve("SM-A042F", 34).basic)
        assertEquals(false, resolve("SM-A042F", 33).basic)
        assertEquals(false, resolve("SM-A045F", 34).basic)
    }

    /** Le résumé ne doit jamais inclure le message, le nom du fichier ni le chemin du projet. */
    @Test
    fun javaCrashSummary() {
        val cause = IllegalStateException("private").apply {
            stackTrace = arrayOf(StackTraceElement("com.qurancaption.Player", "start", "private.kt", 42))
        }
        assertEquals("QCJ:java.lang.IllegalStateException com.qurancaption.Player.start:42",
            JavaCrash.summary(RuntimeException("private", cause)).toString(Charsets.US_ASCII))
        cause.stackTrace = arrayOf(StackTraceElement("x".repeat(200), "read", "private.kt", 1))
        assertEquals(128, JavaCrash.summary(cause).size)
    }

    /** La reprise change de processus sans détourner le lecteur ni modifier le prochain export sain. */
    @Test
    fun isolatedExportRecovery() {
        val main = ExportService::class.java
        val backup = ExportRecoveryService::class.java
        val preview = PreviewService::class.java
        assertEquals(backup, nextRenderService(main, true))
        assertEquals(main, nextRenderService(backup, true))
        assertEquals(main, nextRenderService(backup, false))
        assertEquals(main, nextRenderService(main, false))
        assertEquals(preview, nextRenderService(preview, true))
    }

    /** Chaque redémarrage avance au plus d'un niveau, sans réactiver Vulkan. */
    @Test
    fun progressiveRecovery() {
        for (signal in listOf(0, 6, 7, 11)) {
            assertEquals(PreviewMode.LIGHT, PreviewMode.afterExit(PreviewMode.NORMAL, true, signal))
            assertEquals(PreviewMode.FULL, PreviewMode.afterExit(PreviewMode.LIGHT, true, signal))
            assertEquals(PreviewMode.FULL, PreviewMode.afterExit(PreviewMode.FULL, true, signal))
            assertEquals(PreviewMode.NORMAL, PreviewMode.afterExit(PreviewMode.NORMAL, false, signal))
        }
        assertEquals(PreviewMode.NORMAL, PreviewMode.afterExit(PreviewMode.NORMAL, true, 9))
    }
}
