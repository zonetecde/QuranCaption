package com.qurancaption

import android.app.ActivityManager
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.BatteryManager
import android.os.Build
import android.os.PowerManager
import android.os.Process
import android.os.SystemClock
import java.io.File
import java.io.InputStream
import java.util.concurrent.Executors
import java.util.concurrent.SynchronousQueue
import java.util.concurrent.ThreadPoolExecutor
import java.util.concurrent.TimeUnit
import org.json.JSONArray
import org.json.JSONObject

/** Relevés techniques privés associés au processus dont Android signale l'arrêt. */
internal object CrashContext {
    private const val TRACE_LIMIT = 64 * 1024
    private const val SNAPSHOT_LIMIT = 16 * 1024
    private const val MAX_AGE_MS = 2 * 60 * 1000L
    private val processes = setOf("main", "preview", "export")
    private val pidHeader = Regex("----- pid (\\d{1,10}) at .+ -----")
    private val javaFrame = Regex("""at ([A-Za-z0-9_$.<>]{1,140})\((?:[A-Za-z0-9_$. -]+(?::(\d{1,7}))?)\)""")
    private val nativeFrame = Regex("""native: #\d+ pc ([A-Fa-f0-9]{1,16}) +(?:\S*[/!])?(lib[A-Za-z0-9_.-]{1,80}\.so)(?: .*|$)""")
    private val sitePattern = Regex("""[A-Za-z0-9._:@+$ ()-]{1,160}""")
    private val recordName = Regex("""(?:main|preview|export)-\d+\.json""")
    private val traceReader by lazy {
        ThreadPoolExecutor(0, 1, 15, TimeUnit.SECONDS, SynchronousQueue(),
            { task -> Thread(task, "qc-anr-trace").apply { isDaemon = true } })
    }
    private var mainStarted = false
    private var mainSamples = 0

    /** Échantillonne hors interface et réévalue le réglage de partage à chaque prélèvement. */
    @Synchronized
    fun startMain(context: Context, compatibility: AndroidCompatibility) {
        if (mainStarted || Build.VERSION.SDK_INT < 30) return
        mainStarted = true
        val app = context.applicationContext
        Executors.newSingleThreadScheduledExecutor { task ->
            Thread(task, "qc-crash-context").apply { isDaemon = true }
        }.scheduleWithFixedDelay({
            runCatching {
                if (compatibility.sharing) record(app, "main", null, true)
                if (mainSamples++ % 10 == 0) prune(app)
            }
        }, 0, 30, TimeUnit.SECONDS)
    }

    /** Retient un emplacement de code court, sans fichier source, chemin ni message d'erreur. */
    fun safeSite(site: String): String? =
        site.takeIf { it.isNotBlank() && sitePattern.matches(it) }

    /** Lit un seul flux de l'OS à la fois et rend la main même si ce flux reste bloqué. */
    fun anrFrames(pid: Int, processName: String, open: () -> InputStream?): List<String> {
        val task = runCatching {
            traceReader.submit<List<String>> { open()?.use { readAnr(it, pid, processName) }.orEmpty() }
        }.getOrNull() ?: return emptyList()
        return runCatching { task.get(350, TimeUnit.MILLISECONDS) }.getOrElse {
            task.cancel(true)
            emptyList()
        }
    }

    /** Filtre la pile du thread principal pour le PID et le processus exacts de l'arrêt. */
    fun readAnr(input: InputStream, pid: Int, processName: String): List<String> {
        val bytes = ByteArray(TRACE_LIMIT)
        var size = 0
        while (size < bytes.size) {
            val count = input.read(bytes, size, bytes.size - size)
            if (count <= 0) break
            size += count
        }
        val frames = mutableListOf<String>()
        var correctPid = false
        var correctProcess = false
        var main = false
        for (raw in String(bytes, 0, size, Charsets.UTF_8).lineSequence()) {
            val line = raw.trim()
            if (line.startsWith("-----")) {
                if (main) break
                correctPid = pidHeader.matchEntire(line)?.groupValues?.get(1)?.toIntOrNull() == pid
                correctProcess = false
            } else if (line.startsWith("Cmd line:")) {
                correctProcess = correctPid && line.substringAfter(':').trim() == processName
            } else if (line.startsWith('"')) {
                if (main) break
                main = correctProcess && line.startsWith("\"main\" ") && " tid=1 " in "$line "
            } else if (main && line.length <= 512) {
                val frame = javaFrame.matchEntire(line)?.let {
                    val method = it.groupValues[1].replace("<", "").replace(">", "")
                    val number = it.groupValues[2]
                    if (number.isEmpty()) method else "$method:$number"
                } ?: nativeFrame.matchEntire(line)?.let {
                    "${it.groupValues[2]}+0x${it.groupValues[1].trimStart('0').ifEmpty { "0" }}"
                }
                if (frame != null) safeSite(frame)?.let { frames.add(it) }
                if (frames.size == 32) break
            }
        }
        return frames
    }

    /** Privilégie un emplacement de l'application, puis un appel Java, pour le regroupement. */
    fun anrSite(frames: List<String>): String? =
        frames.firstOrNull { it.startsWith("com.qurancaption.") || it.startsWith("libqurancaption_lib.so+") }
            ?: frames.firstOrNull { "+0x" !in it }
            ?: frames.firstOrNull()

    /** Écrit par renommage pour que l'éditeur ne lise jamais un instantané partiel. */
    fun record(context: Context, component: String, renders: String?, sharing: Boolean, graphics: JSONObject? = null) {
        if (Build.VERSION.SDK_INT < 30 || component !in processes) return
        runCatching {
            val now = System.currentTimeMillis()
            val startedAt = now - (SystemClock.elapsedRealtime() - Process.getStartElapsedRealtime())
            val data = JSONObject().put("sampled_at", now)
            if (renders != null && renders.length <= SNAPSHOT_LIMIT) {
                runCatching { JSONArray(renders) }.getOrNull()
                    ?.takeIf { it.length() in 1..3 }?.let { data.put("renders", it) }
            }
            if (sharing) resources(context, data)
            val snapshot = JSONObject().put("started_at", startedAt).put("version", BuildConfig.VERSION_NAME)
                .put("context", data)
            if (sharing && graphics != null) snapshot.put("graphics", graphics)
            val target = file(context, component, Process.myPid())
            target.parentFile?.mkdirs()
            val pending = File(target.path + ".tmp")
            try {
                pending.writeText(snapshot.toString())
                pending.renameTo(target)
            } finally {
                pending.delete()
            }
        }
    }

    /** Associe seulement les données d'une instance active peu avant cet arrêt. */
    fun read(context: Context, component: String, pid: Int, since: Long, stoppedAt: Long, version: String): JSONObject? {
        if (pid <= 0 || component !in processes) return null
        return runCatching {
            val source = file(context, component, pid)
            if (source.length() !in 1..SNAPSHOT_LIMIT.toLong()) return null
            val snapshot = JSONObject(source.readText())
            val data = snapshot.getJSONObject("context")
            if (snapshot.optString("version") == version &&
                currentSample(since, snapshot.getLong("started_at"), data.getLong("sampled_at"), stoppedAt)) {
                snapshot
            } else null
        }.getOrNull()
    }

    /** Écarte un PID réutilisé après le crash et les relevés d'une activité ancienne. */
    fun currentSample(since: Long, startedAt: Long, sampledAt: Long, stoppedAt: Long): Boolean =
        startedAt in 1..sampledAt && sampledAt in since..stoppedAt && stoppedAt - sampledAt <= MAX_AGE_MS

    /** Utilise les mêmes seuils que l'adaptation vidéo et omet les capteurs indisponibles. */
    private fun resources(context: Context, data: JSONObject) {
        val thermal = runCatching {
            context.getSystemService(PowerManager::class.java).currentThermalStatus.takeIf { it in 0..6 }
        }.getOrNull()
        if (thermal != null) data.put("thermal_status", thermal)
        runCatching {
            val info = ActivityManager.MemoryInfo()
            context.getSystemService(ActivityManager::class.java).getMemoryInfo(info)
            data.put("total_ram_mb", info.totalMem.coerceAtLeast(0) / 1048576)
                .put("available_ram_mb", info.availMem.coerceAtLeast(0) / 1048576)
                // La chauffe est affichée séparément et ne doit pas simuler un manque de RAM.
                .put("memory_pressure", AndroidResources.pressure(info, 0))
        }
        runCatching {
            context.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
                ?.getIntExtra(BatteryManager.EXTRA_TEMPERATURE, Int.MIN_VALUE)
                ?.takeIf { it in -1000..2000 }?.let { data.put("battery_temp_deci_c", it) }
        }
    }

    /** Le nom privé contient seulement le composant connu et le PID de l'OS. */
    private fun file(context: Context, component: String, pid: Int): File =
        File(File(context.noBackupFilesDir, "CrashContexts"), "$component-$pid.json")

    /** Limite les relevés conservés après les redémarrages normaux des moteurs. */
    private fun prune(context: Context) {
        val before = System.currentTimeMillis() - 7 * 86400 * 1000L
        File(context.noBackupFilesDir, "CrashContexts").listFiles { _, name -> recordName.matches(name) }
            ?.sortedByDescending { it.lastModified() }?.forEachIndexed { index, file ->
                if (index >= 30 || file.lastModified() < before) file.delete()
            }
    }
}
