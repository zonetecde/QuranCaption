package com.qurancaption

import org.junit.Assert.*
import org.junit.Test

class CrashContextTest {
    /** Ignore les autres processus, threads et données privées des traces brutes. */
    @Test
    fun filtersAnrForTheExactProcessAndMainThread() {
        val trace = """
            ----- pid 18 at 2026-12-31 11:15:12 -----
            Cmd line: com.qurancaption:export
            "main" prio=5 tid=1 Runnable
              at foreign.Site.run(Private.java:42)
            ----- end 18 -----
            ----- pid 22 at 2026-12-31 11:15:13 -----
            Cmd line: com.qurancaption:export
            "worker" prio=5 tid=2 WAITING
              at ignored.Worker.work(Worker.java:10)
            "main" prio=5 tid=1 Native
              | state=S
              native: #00 pc 0000000000009abc /data/app/private/base.apk!libqurancaption_lib.so (private+32)
              at android.os.BinderProxy.transactNative(Native method)
              at com.qurancaption.ExportService.onCreate(RenderService.kt:175)
              - waiting to lock private content
            "main" prio=5 tid=3 WAITING
              at ignored.Duplicate.run(Other.java:91)
            ----- end 22 -----
        """.trimIndent()
        val frames = CrashContext.readAnr(trace.byteInputStream(), 22, "com.qurancaption:export")
        assertEquals(listOf("libqurancaption_lib.so+0x9abc", "android.os.BinderProxy.transactNative",
            "com.qurancaption.ExportService.onCreate:175"), frames)
        assertEquals("libqurancaption_lib.so+0x9abc", CrashContext.anrSite(frames))
        assertTrue(CrashContext.readAnr(trace.byteInputStream(), 22, "com.qurancaption:preview").isEmpty())
    }

    /** Borne la lecture à 64 Kio et la pile à 32 emplacements techniques. */
    @Test
    fun rejectsOversizedAndTruncatedTraces() {
        val noHeader = (" ".repeat(1023) + "\n").repeat(64)
        val header = "----- pid 22 at 2026-12-31 -----\nCmd line: app\n\"main\" prio=5 tid=1 Runnable\n"
        val frame = "  at com.qurancaption.Jobs.run(Jobs.kt:18)\n"
        assertTrue(CrashContext.readAnr((noHeader + header + frame).byteInputStream(), 22, "app").isEmpty())
        assertTrue(CrashContext.readAnr((header + frame.dropLast(3)).byteInputStream(), 22, "app").isEmpty())
        assertEquals(32, CrashContext.readAnr((header + frame.repeat(80)).byteInputStream(), 22, "app").size)
        assertNull(CrashContext.safeSite("com.qurancaption.Jobs.run(C:\\private\\project.qc)"))
        assertNull(CrashContext.safeSite("x".repeat(161)))
    }

    /** Un blocage du service de traces laisse l'application signaler l'ANR sans pile. */
    @Test(timeout = 3000)
    fun stopsWaitingForAnUnresponsiveTrace() {
        val started = java.util.concurrent.CountDownLatch(1)
        val released = java.util.concurrent.CountDownLatch(1)
        val block = java.util.concurrent.CountDownLatch(1)
        try {
            val frames = CrashContext.anrFrames(22, "app") {
                started.countDown()
                try {
                    block.await()
                    null
                } finally {
                    released.countDown()
                }
            }
            assertEquals(0L, started.count)
            assertTrue(frames.isEmpty())
            assertTrue(released.await(1, java.util.concurrent.TimeUnit.SECONDS))
        } finally {
            block.countDown()
        }
    }

    /** Un relevé futur, trop ancien ou d'une autre session ne précède pas cet arrêt. */
    @Test
    fun validatesCrashSnapshotTime() {
        assertTrue(CrashContext.currentSample(1000L, 800L, 1200L, 3000L))
        assertFalse(CrashContext.currentSample(1000L, 800L, 999L, 3000L))
        assertFalse(CrashContext.currentSample(1000L, 800L, 3100L, 3000L))
        assertFalse(CrashContext.currentSample(1000L, 800L, 1200L, 180000L))
        assertFalse(CrashContext.currentSample(1000L, 1201L, 1200L, 3000L))
    }
}
