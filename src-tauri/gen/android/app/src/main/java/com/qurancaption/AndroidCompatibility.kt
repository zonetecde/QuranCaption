package com.qurancaption

import android.app.ActivityManager
import android.content.Context
import android.os.Build
import android.os.PowerManager
import android.util.AtomicFile
import android.util.Base64
import com.fasterxml.jackson.databind.JsonNode
import java.io.ByteArrayOutputStream
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import org.json.JSONObject

/** Mesures locales réutilisées par le lecteur. Aucun contexte graphique créé pour la détection. */
internal object AndroidResources {
    /** Le périmètre de l'adaptateur évite de mélanger les pilotes Vulkan et GLES. */
    private fun file(context: Context, backend: String) =
        AtomicFile(File(context.noBackupFilesDir, "graphics-$backend.json"))

    /** Enregistre uniquement les champs du pilote et de la version système, au premier rendu. */
    fun record(context: Context, name: String, driver: String, backend: String) {
        if (backend !in setOf("Vulkan", "Gl")) return
        runCatching {
            val file = file(context, backend)
            val json = JSONObject().put("gpu", name.filterNot(Char::isISOControl).trim().take(160))
                .put("driver", driver.filterNot(Char::isISOControl).trim().take(160)).put("os", Build.FINGERPRINT).toString()
            if (runCatching { file.readFully().decodeToString() }.getOrNull() == json) {
                // Les compteurs décrivent le dernier moteur actif, même après un repli vers GLES.
                file.baseFile.setLastModified(System.currentTimeMillis())
                return
            }
            val output = file.startWrite()
            try {
                output.write(json.toByteArray())
                file.finishWrite(output)
            } catch (error: Exception) {
                file.failWrite(output)
            }
        }
    }

    /** Ignore les pilotes d'une ancienne installation Android. */
    fun adapters(context: Context): Map<String, Pair<String, String>> =
        listOf("Vulkan", "Gl").sortedByDescending { file(context, it).baseFile.lastModified() }.mapNotNull { backend ->
            runCatching {
                val value = JSONObject(file(context, backend).readFully().decodeToString())
                require(value.getString("os") == Build.FINGERPRINT)
                backend to (value.getString("gpu") to value.getString("driver"))
            }.getOrNull()
        }.toMap()

    /** Évite un budget fixe sur les téléphones à petite mémoire et pendant la surchauffe. */
    fun pressure(context: Context): Int = runCatching {
        val info = ActivityManager.MemoryInfo()
        context.getSystemService(ActivityManager::class.java).getMemoryInfo(info)
        val heat = if (Build.VERSION.SDK_INT >= 29)
            context.getSystemService(PowerManager::class.java).currentThermalStatus else 0
        pressure(info, heat)
    }.getOrDefault(0)

    /** Calcule la même pression pour l'adaptation vidéo et le contexte d'un crash. */
    fun pressure(info: ActivityManager.MemoryInfo, heat: Int): Int = when {
        info.lowMemory || info.availMem <= info.threshold || heat >= 4 -> 2
        info.availMem < info.threshold * 2 || heat >= 3 -> 1
        else -> 0
    }
}

/** Instantané par processus principal. Une publication reçue aujourd'hui ne change jamais un export en cours. */
internal class AndroidCompatibility private constructor(private val context: Context) {
    companion object {
        @Volatile private var instance: AndroidCompatibility? = null

        /** Évite un nouveau tirage ou une réactivation du cache lors d'une recréation de l'activité. */
        fun get(context: Context): AndroidCompatibility = instance ?: synchronized(this) {
            instance ?: AndroidCompatibility(context.applicationContext).also { instance = it }
        }
    }

    private val reports by lazy {
        java.util.concurrent.ThreadPoolExecutor(0, 1, 15, java.util.concurrent.TimeUnit.SECONDS,
            java.util.concurrent.ArrayBlockingQueue(16), java.util.concurrent.ThreadPoolExecutor.DiscardPolicy())
    }
    private val cache = context.getSharedPreferences("android-compatibility", Context.MODE_PRIVATE)
    private val prefs = context.getSharedPreferences("crash-reports", Context.MODE_PRIVATE)
    private val manager = context.getSystemService(ActivityManager::class.java)
    private val total = runCatching {
        val info = ActivityManager.MemoryInfo()
        manager.getMemoryInfo(info)
        (info.totalMem / 1048576).toInt()
    }.getOrDefault(0)
    private val graphics = AndroidResources.adapters(context)
    private val profile = DeviceProfile(Build.MODEL, Build.VERSION.SDK_INT, Build.DEVICE,
        Build.MANUFACTURER, Build.SUPPORTED_ABIS.firstOrNull().orEmpty(), total,
        BuildConfig.VERSION_CODE, graphics.values.toList())
    val sharing: Boolean get() = prefs.getBoolean("shareStability", true)
    private val publicKey by lazy {
        Base64.decode(resource(R.raw.android_compatibility_public), Base64.DEFAULT)
    }
    private val bucket = cache.getInt("bucket", -1).takeIf { it in 0..99 }
        ?: kotlin.random.Random.nextInt(100).also { cache.edit().putInt("bucket", it).apply() }

    /** Distingue les incidents d'une autre version, sans effacer les préférences historiques. */
    private val build = "${profile.app}/${Build.FINGERPRINT}"
    val rules: CompatibilityRules.Result
    private val memoryBudget = when {
        manager.isLowRamDevice -> 96
        total in 1..2200 -> 128
        total in 2201..4200 -> 256
        else -> 384
    }

    init {
        if (prefs.getString("recoveryBuild", build) != build) {
            prefs.edit().remove("previewRecovery").remove("previewNotice")
                .remove("previewPid").remove("previewStarted")
                .remove("safeExport-h264").remove("safeExport-h265").apply()
        }
        prefs.edit().putString("recoveryBuild", build).apply()
        val remote = activate()
        val base = CompatibilityRules.parse(resource(R.raw.android_compatibility))
        rules = CompatibilityRules.resolve(base, remote, profile, bucket, System.currentTimeMillis() / 1000)
        report("app_opened")
    }

    /** Le choix local de partage reste indépendant des rapports de crash. */
    fun consent(enabled: Boolean) {
        prefs.edit().putBoolean("shareStability", enabled).apply()
        if (!enabled) {
            reports.queue.clear()
            prefs.edit().remove("compatibility").apply()
        }
    }

    /** Envoi ponctuel sans identifiant ni donnée de projet, sans conservation en cas d'échec. */
    fun report(event: String) {
        if (!sharing) return
        reports.execute {
            if (!sharing) return@execute
            runCatching {
                val data = diagnostics().put("event", event).put("version", BuildConfig.VERSION_NAME)
                val bytes = data.toString().toByteArray()
                val url = URL("https://api.qurancaption.com/android/compatibility/stability")
                val connection = url.openConnection() as HttpURLConnection
                try {
                    connection.connectTimeout = 4000
                    connection.readTimeout = 4000
                    connection.instanceFollowRedirects = false
                    connection.doOutput = true
                    connection.setRequestProperty("Content-Type", "application/json")
                    connection.setFixedLengthStreamingMode(bytes.size)
                    if (sharing) {
                        connection.outputStream.use { it.write(bytes) }
                        connection.responseCode
                    }
                } finally {
                    connection.disconnect()
                }
            }
        }
    }

    /** Lit les deux petites ressources livrées avec l'APK. */
    private fun resource(id: Int) = context.resources.openRawResource(id).bufferedReader().use { it.readText() }

    /** Valide à nouveau la signature à la lecture, même après une restauration Android. */
    private fun checked(value: String?): JsonNode? = value?.let {
        runCatching { CompatibilityRules.verified(it, publicKey) { data ->
            Base64.decode(data, Base64.DEFAULT)
        } }.getOrNull()
    }

    /** Isole une version qui échoue deux fois et conserve le dernier cache sain. */
    private fun activate(): JsonNode? {
        val current = cache.getString("current", null)
        val previous = cache.getString("previous", null)
        val pending = cache.getString("pending", null)
        val failed = cache.getInt("failed", 0) + if (cache.getBoolean("starting", false)) 1 else 0
        val valid = checked(current)
        val rollback = failed >= 2 || valid == null
        val fallback = if (rollback) previous else current
        val candidate = checked(pending)?.takeIf {
            val version = it["version"].intValue()
            version == cache.getInt("highest", 0) && version > (valid?.get("version")?.intValue() ?: 0)
        }
        val selected = candidate ?: if (rollback) checked(previous) else valid
        val edit = cache.edit().remove("pending")
        if (candidate != null) edit.putString("previous", fallback).putString("current", pending)
        else if (rollback) edit.putString("current", previous).remove("previous")
        val starting = selected != null
        edit.putBoolean("starting", starting)
            .putInt("failed", if (candidate != null || rollback) 0 else failed).apply()
        return selected
    }

    /** Marque la fin du démarrage. Un arrêt ultérieur normal n'est pas un crash. */
    fun ready() {
        cache.edit().putBoolean("starting", false).apply()
    }

    /** Une panne d'un processus de rendu peut être récupérée sans arrêter l'activité. */
    @Synchronized
    fun renderCrash() {
        if (rules.version > 0) cache.edit().putInt("failed", cache.getInt("failed", 0) + 1).apply()
    }

    /** Vérifie le catalogue en arrière-plan, sans cookies, identité locale, ni redirection. */
    fun refresh() {
        if (synchronized(this) {
            val now = System.currentTimeMillis()
            val skip = now - cache.getLong("checkedAt", 0) in 0 until 3600000L
            if (!skip) cache.edit().putLong("checkedAt", now).apply()
            skip
        }) return
        kotlin.concurrent.thread(name = "qc-compatibility", isDaemon = true) {
            runCatching {
                val url = URL("https://api.qurancaption.com/android/compatibility.json")
                val connection = url.openConnection() as HttpURLConnection
                try {
                    connection.connectTimeout = 5000
                    connection.readTimeout = 5000
                    connection.instanceFollowRedirects = false
                    connection.useCaches = false
                    if (connection.responseCode != 200) return@runCatching
                    val output = ByteArrayOutputStream()
                    val buffer = ByteArray(8192)
                    connection.inputStream.use { input ->
                        while (true) {
                            val size = input.read(buffer)
                            if (size < 0) break
                            require(output.size() + size <= CompatibilityRules.LIMIT)
                            output.write(buffer, 0, size)
                        }
                    }
                    val envelope = output.toString("UTF-8")
                    val version = checked(envelope)?.get("version")?.intValue() ?: return@runCatching
                    if (version > cache.getInt("highest", 0)) {
                        cache.edit().putInt("highest", version).putString("pending", envelope).apply()
                    }
                } finally {
                    connection.disconnect()
                }
            }
        }
    }

    val preference: Int get() = prefs.getInt("previewMode", 3)
    val recovery: Int get() = prefs.getInt("previewRecovery", 0)
    val mode: Int get() = maxOf(preference.takeIf { it in 0..2 } ?: rules.mode, recovery)
    val softwareWebView: Boolean get() = rules.actions["webviewHardware"] == false || mode == PreviewMode.FULL

    /** Applique le plafond matériel sans rendre la configuration dépendante du projet. */
    fun settings(): String {
        val data = JSONObject(rules.actions)
        data.put("decoderBudgetMb", minOf(memoryBudget, data.optInt("decoderBudgetMb", 384)))
        data.put("crashDiagnostics", Build.VERSION.SDK_INT >= 30)
        data.put("crashShareResources", sharing)
        return data.toString()
    }

    /** Dimensions techniques bornées, sans le numéro de cohorte ni l'empreinte Android. */
    fun diagnostics(): JSONObject {
        val adapter = AndroidResources.adapters(context).entries.firstOrNull()
        return JSONObject().put("android_manufacturer", profile.manufacturer.take(160))
            .put("android_model", profile.model.take(160)).put("android_device", profile.device.take(160))
            .put("android_sdk", profile.sdk).put("android_ram_mb", total).put("android_abi", profile.abi)
            .put("android_version_code", profile.app).put("android_gpu", adapter?.value?.first?.ifBlank { null })
            .put("android_driver", adapter?.value?.second?.ifBlank { null }).put("gpu_backend", adapter?.key)
            .put("compatibility_version", rules.version)
            .put("compatibility_rules", rules.ids.joinToString(",").take(240))
            .put("compatibility_recovery", recovery).put("compatibility_mode", mode)
    }
}
