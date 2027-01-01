package com.qurancaption

import android.content.Context
import android.content.Intent
import android.content.pm.ActivityInfo
import android.content.res.AssetFileDescriptor
import android.graphics.Bitmap
import android.media.MediaCodecInfo.CodecProfileLevel
import android.media.MediaCodecList
import android.media.MediaFormat
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.ParcelFileDescriptor
import android.view.View
import android.view.ViewGroup
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.annotation.Keep
import androidx.core.content.pm.PackageInfoCompat
import androidx.media3.common.MediaItem
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.common.audio.AudioProcessor
import androidx.media3.common.audio.BaseAudioProcessor
import androidx.media3.exoplayer.DefaultRenderersFactory
import androidx.media3.exoplayer.audio.AudioSink
import androidx.media3.exoplayer.audio.DefaultAudioSink
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.extractor.DefaultExtractorsFactory
import androidx.webkit.WebViewCompat
import com.arthenica.ffmpegkit.FFmpegKit
import com.google.android.gms.tasks.Tasks
import com.google.android.play.core.appupdate.AppUpdateManagerFactory
import com.google.android.play.core.install.model.UpdateAvailability
import java.io.ByteArrayInputStream
import java.io.File
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import org.json.JSONObject
import java.nio.ByteBuffer
import kotlin.math.roundToInt

/** Conserve un emplacement technique dans la fiche d’arrêt Android, sans message ni chemin. */
internal object JavaCrash {
    private var installed = false

    /** Installe le relais une seule fois par processus, même si l’activité est recréée. */
    @androidx.annotation.RequiresApi(30)
    fun install(manager: android.app.ActivityManager) {
        if (installed) return
        val previous = Thread.getDefaultUncaughtExceptionHandler() ?: return
        Thread.setDefaultUncaughtExceptionHandler { thread, error ->
            runCatching { manager.setProcessStateSummary(summary(error)) }
            previous.uncaughtException(thread, error)
        }
        installed = true
    }

    /** Limite le résumé Android à 128 octets ASCII et ignore le texte de l’exception. */
    fun summary(error: Throwable): ByteArray {
        val cause = error.cause ?: error
        val frame = cause.stackTrace.firstOrNull()
        val site = if (frame == null) "" else " ${frame.className}.${frame.methodName}:${frame.lineNumber}"
        return "QCJ:${cause.javaClass.name}$site".take(128).toByteArray(Charsets.US_ASCII)
    }
}

internal object PreviewMode {
    const val NORMAL = 0
    const val LIGHT = 1
    const val FULL = 2

    /** Avance d'un niveau après un crash natif de l'aperçu, jamais après une fermeture système. */
    fun afterExit(mode: Int, native: Boolean, signal: Int): Int =
        // Android peut indiquer 0 pour un SIGSEGV confirmé dans la trace native.
        if (native && signal in setOf(0, 6, 7, 11)) minOf(mode + 1, FULL) else mode
}

class MainActivity : TauriActivity(), com.qurancaption.androidmedia.PreviewSurface, AudioBridge {
    /** Partage le tampon Android, sans copie des pixels dans l'éditeur. */
    override fun previewSurface(surface: android.view.Surface?) = RenderLink.preview.surface(surface)

    /** Lance la liaison depuis un thread Rust, jamais depuis le fil de l'interface. */
    @Keep
    fun nativeRenderConnect(export: Boolean, commands: Int, host: Int, presets: Int) =
        (if (export) RenderLink.export else RenderLink.preview).connect(this, commands, host, presets)

    /** Détache le service inactif avant la fermeture du canal Rust. */
    @Keep
    fun nativeRenderRelease(export: Boolean, stalled: Boolean, failed: Boolean) =
        (if (export) RenderLink.export else RenderLink.preview).release(applicationContext, stalled, failed)

    /** Seuls les crashs natifs confirmés justifient un changement de profil durable. */
    @Keep
    fun nativeRenderExit(export: Boolean): Int {
        val link = if (export) RenderLink.export else RenderLink.preview
        val reason = link.exitReason(this)
        if (reason != android.app.ApplicationExitInfo.REASON_CRASH_NATIVE) return reason
        protection.renderCrash()
        if (!export) recoverMode(true, 0)
        return reason
    }

    /** Mémorise le réglage de secours après un export réussi avec ce codec. */
    @Keep
    fun nativeSafeExport(codec: String, remember: Boolean): Boolean {
        if (codec !in setOf("h264", "h265")) return false
        val prefs = getSharedPreferences("crash-reports", MODE_PRIVATE)
        val key = "safeExport-$codec"
        if (remember) prefs.edit().putBoolean(key, true).apply()
        return prefs.getBoolean(key, false)
    }
    private var mainWebView: WebView? = null
    private val protection by lazy { AndroidCompatibility.get(this) }

    /** Configuration figée de la session, transmise au démarrage de chaque moteur. */
    @Keep
    fun renderSettings(): String = protection.settings()

    /** État technique local pour les réglages et la télémétrie autorisée. */
    @Keep
    fun nativeCompatibility(): String = protection.diagnostics()
        .put("preference", protection.preference).put("basic", protection.rules.basic)
        .put("sharing", protection.sharing).put("softwareWebView", protection.softwareWebView).toString()

    /** Modifie uniquement le partage des compteurs de stabilité. */
    @Keep
    fun nativeStabilityConsent(enabled: Boolean) = protection.consent(enabled)

    /** Accepte seulement les résultats connus du lecteur et de l'export. */
    @Keep
    fun nativeStability(code: Int) {
        val event = when (code) {
            1 -> "preview_opened"
            2 -> "preview_failed"
            3 -> "video_exported"
            4 -> "video_export_failed"
            5 -> "recovered"
            else -> return
        }
        protection.report(event)
    }

    /** L'activité peut ouvrir un adaptateur lors d'une sonde avant le premier lecteur. */
    @Keep
    fun nativeAdapter(name: String, driver: String, backend: String) =
        AndroidResources.record(this, name, driver, backend)

    /** Actualise uniquement la couche graphique de la WebView active. */
    private fun updateWebView() = runOnUiThread {
        mainWebView?.setLayerType(if (protection.softwareWebView) View.LAYER_TYPE_SOFTWARE else View.LAYER_TYPE_NONE, null)
    }

    /** Distingue la préférence explicite, le catalogue automatique et la récupération après crash. */
    @Keep
    fun nativePreviewMode(change: Int): Int {
        val prefs = getSharedPreferences("crash-reports", MODE_PRIVATE)
        if (change == -2) {
            val notice = prefs.getInt("previewNotice", 0)
            if (notice != 0) prefs.edit().remove("previewNotice").apply()
            return notice
        }
        if (change in PreviewMode.NORMAL..3) {
            val edit = prefs.edit().remove("previewNotice").remove("previewRecovery")
            if (change == 3) edit.remove("previewMode") else edit.putInt("previewMode", change)
            edit.apply()
            updateWebView()
        }
        return protection.mode
    }

    /** Conserve le choix de l'utilisateur lorsqu'un crash force un mode de secours. */
    private fun recoverMode(native: Boolean, signal: Int) {
        val mode = protection.mode
        val next = PreviewMode.afterExit(mode, native, signal)
        if (next != mode) {
            getSharedPreferences("crash-reports", MODE_PRIVATE).edit()
                .putInt("previewRecovery", next).putInt("previewNotice", next).apply()
            updateWebView()
        }
    }

    /** Applique la récupération avant la création de la WebView, sans attendre l'envoi du rapport. */
    private fun recoverPreview() {
        if (Build.VERSION.SDK_INT < 30) return
        val prefs = getSharedPreferences("crash-reports", MODE_PRIVATE)
        val pid = prefs.getInt("previewPid", 0)
        if (pid == 0 || pid == android.os.Process.myPid()) return
        val started = prefs.getLong("previewStarted", Long.MAX_VALUE)
        val edit = prefs.edit().remove("previewPid").remove("previewStarted")
        val exit = runCatching {
            getSystemService(android.app.ActivityManager::class.java)
                .getHistoricalProcessExitReasons(packageName, pid, 1).firstOrNull()
        }.getOrNull()
        if (exit != null && exit.processName == packageName && exit.pid == pid && exit.timestamp >= started) {
            recoverMode(exit.reason == android.app.ApplicationExitInfo.REASON_CRASH_NATIVE, exit.status)
        }
        edit.apply()
    }

    /** Relève les crashs et ANR confirmés de nos processus depuis le dernier lancement. */
    @Keep
    @Synchronized
    fun nativeCrashDirectory(): String {
        val dir = File(cacheDir, "CrashReports")
        if (android.os.Build.VERSION.SDK_INT < 30 || checkedCrashes) return dir.path
        checkedCrashes = true
        val prefs = getSharedPreferences("crash-reports", MODE_PRIVATE)
        val previous = if (protection.sharing)
            runCatching { JSONObject(prefs.getString("compatibility", "{}")!!) }.getOrNull() else null
        val since = prefs.getLong("since", 0)
        val version = prefs.getString("version", null)
        val now = System.currentTimeMillis()
        val current = packageManager.getPackageInfo(packageName, 0).versionName
        prefs.edit().putLong("since", now).putString("version", current)
            .putString("compatibility", if (protection.sharing) protection.diagnostics().toString() else null).apply()
        // Le premier relevé doit être postérieur à la borne de cette session.
        runCatching { CrashContext.startMain(applicationContext, protection) }
        if (since == 0L || version == null) return dir.path
        val manager = getSystemService(android.app.ActivityManager::class.java)
        val exits = manager.getHistoricalProcessExitReasons(packageName, 0, 10)
        for (exit in exits) {
            if (exit.processName !in setOf(packageName, "$packageName:preview", "$packageName:export", "$packageName:export_recovery") ||
                exit.timestamp !in since until now) continue
            val native = exit.reason == android.app.ApplicationExitInfo.REASON_CRASH_NATIVE
            val anr = exit.reason == android.app.ApplicationExitInfo.REASON_ANR
            if (!native && !anr && exit.reason != android.app.ApplicationExitInfo.REASON_CRASH) continue
            dir.mkdirs()
            val id = java.util.UUID.randomUUID().toString().replace("-", "")
            val component = exit.processName.substringAfter(':', "main").removeSuffix("_recovery")
            val reason = when {
                anr -> "ANR"
                native -> "Native crash (signal ${exit.status})" + exit.processName.removePrefix(packageName)
                else -> "Java crash" + exit.processName.removePrefix(packageName)
            }
            val report = JSONObject().put("platform", "android").put("version", version)
                .put("component", component).put("time", exit.timestamp)
                .put("os", "${Build.VERSION.RELEASE} · ${Build.MODEL}".take(160))
                .put("arch", android.os.Build.SUPPORTED_ABIS.firstOrNull()).put("reason", reason)
            // L'incident appartient à la session précédente, même après une mise à jour.
            previous?.keys()?.forEach { key ->
                if (key.startsWith("android_") || key.startsWith("compatibility_")) {
                    report.put(key, previous.get(key))
                } else if (key == "gpu_backend") {
                    report.put("backend", previous.get(key))
                }
            }
            CrashContext.read(this, component, exit.pid, since, exit.timestamp, version)?.let { sample ->
                val data = sample.getJSONObject("context")
                if (protection.sharing) {
                    sample.optJSONObject("graphics")?.let { adapter ->
                        for (key in listOf("android_gpu", "android_driver", "backend")) {
                            if (adapter.has(key)) report.put(key, adapter.get(key))
                        }
                    }
                } else {
                    for (key in listOf("total_ram_mb", "available_ram_mb", "memory_pressure",
                        "thermal_status", "battery_temp_deci_c")) data.remove(key)
                }
                if (data.length() > 1) report.put("context", data)
            }
            if (anr) {
                val frames = CrashContext.anrFrames(exit.pid, exit.processName) { exit.traceInputStream }
                if (frames.isNotEmpty()) report.put("stack", org.json.JSONArray(frames))
                CrashContext.anrSite(frames)?.let { report.put("site", it) }
            } else if (!native) {
                val summary = exit.processStateSummary?.toString(Charsets.US_ASCII)
                if (summary != null && summary.startsWith("QCJ:") && summary.length > 4) {
                    val frame = summary.substring(4)
                    report.put("stack", org.json.JSONArray().put(frame))
                    CrashContext.safeSite(frame.replace("<", "").replace(">", ""))?.let { report.put("site", it) }
                }
            }
            if (native && android.os.Build.VERSION.SDK_INT >= 31) {
                val file = File(dir, "$id.dmp")
                runCatching {
                    exit.traceInputStream?.use { input ->
                        file.outputStream().use { output ->
                            val buffer = ByteArray(16384)
                            var size = 0
                            while (true) {
                                val count = input.read(buffer)
                                if (count < 0) break
                                size += count
                                check(size <= 64 * 1024 * 1024)
                                output.write(buffer, 0, count)
                            }
                            check(size > 0)
                        }
                    }
                }.onFailure { file.delete() }
            }
            File(dir, "$id.json").writeText(report.toString())
        }
        return dir.path
    }

    private var checkedCrashes = false

    /** Rend les modules installés à la demande visibles à l’activité. */
    override fun attachBaseContext(base: Context) {
        super.attachBaseContext(base)
        com.google.android.play.core.splitcompat.SplitCompat.installActivity(this)
    }

    /**
     * Initialise le lecteur audio natif au démarrage de l'activité.
     *
     * @param savedInstanceState État Android restauré.
     */
    override fun onCreate(savedInstanceState: Bundle?) {
        if (Build.VERSION.SDK_INT >= 30) {
            JavaCrash.install(applicationContext.getSystemService(android.app.ActivityManager::class.java))
        }
        AndroidCompatibility.get(this)
        recoverPreview()
        super.onCreate(savedInstanceState)
        protection.refresh()
        window.addFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        NativeAudioPlayer.initialize(this)
    }

    /** Conserve le lien si Android restaure l'activité avant le chargement du plugin Tauri. */
    override fun onNewIntent(intent: Intent) {
        if (intent.dataString == com.qurancaption.androidmedia.ExportForegroundService.MONITOR_URL) {
            setIntent(intent)
        }
        super.onNewIntent(intent)
    }

    /** Installe le flux natif des médias locaux sur la WebView créée par Tauri. */
    override fun onWebViewCreate(webView: WebView) {
        super.onWebViewCreate(webView)
        mainWebView = webView
        if (protection.softwareWebView) webView.setLayerType(View.LAYER_TYPE_SOFTWARE, null)
        webView.postDelayed({ protection.ready() }, 30000)
        // Wry installe son client après onWebViewCreate, dans le même tour de la boucle Android.
        webView.post {
            if (isDestroyed || mainWebView !== webView) return@post
            val client = WebViewCompat.getWebViewClient(webView)
            if (client !is LocalMediaWebViewClient) webView.webViewClient = LocalMediaWebViewClient(client)
        }
    }

    /** Un passage en arrière-plan n'est pas un échec au démarrage. */
    override fun onStop() {
        protection.ready()
        super.onStop()
    }

    /** Retourne le code de version du paquet installé. */
    @Keep
    fun nativeInstalledVersionCode(): Long =
        PackageInfoCompat.getLongVersionCode(packageManager.getPackageInfo(packageName, 0))

    /** Lit la version proposée par Play sans lancer le flux d'installation. */
    @Keep
    fun nativePlayUpdateCode(): Long = runCatching {
        val info = Tasks.await(AppUpdateManagerFactory.create(this).appUpdateInfo, 5, TimeUnit.SECONDS)
        when (info.updateAvailability()) {
            UpdateAvailability.UPDATE_AVAILABLE -> info.availableVersionCode().toLong()
            UpdateAvailability.UPDATE_NOT_AVAILABLE -> 0L
            else -> -1L
        }
    }.getOrDefault(-1L)


    /**
     * Passe en paysage pendant le plein écran vidéo ou restaure le portrait.
     *
     * @param allowed Vrai pour forcer le paysage, faux pour verrouiller le portrait.
     */
    @Keep
    fun nativeSetLandscapeAllowed(allowed: Boolean) = runOnUiThread {
        requestedOrientation = if (allowed) {
            ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
        } else {
            ActivityInfo.SCREEN_ORIENTATION_PORTRAIT
        }
    }

    /**
     * Charge la galerie dans une WebView temporaire et renvoie les modèles détectés.
     *
     * @param script Script de collecte des modèles et de leurs aperçus.
     * @return Liste JSON des modèles, vide en cas d'erreur ou de délai dépassé.
     */
    @Keep
    fun nativeLoadThumbnailTemplates(script: String): String {
        val latch = CountDownLatch(1)
        var result = "[]"
        runOnUiThread {
            val handler = Handler(Looper.getMainLooper())
            var webView: WebView? = null
            var completed = false

            /**
             * Libère la WebView et débloque l'appel JNI une seule fois.
             * @param data Liste JSON récupérée.
             */
            fun finish(data: String) {
                if (completed) return
                completed = true
                result = data
                handler.removeCallbacksAndMessages(null)
                webView?.let { view ->
                    view.stopLoading()
                    (view.parent as? ViewGroup)?.removeView(view)
                    view.destroy()
                }
                latch.countDown()
            }

            try {
                val view = WebView(this)
                webView = view
                view.visibility = View.INVISIBLE
                view.settings.javaScriptEnabled = true
                view.settings.domStorageEnabled = true
                var injected = false
                view.webViewClient = object : WebViewClient() {
                    /** Exécute la collecte après le chargement de la galerie. */
                    override fun onPageFinished(view: WebView, url: String) {
                        if (!injected && Uri.parse(url).host == "quranthumbnails.com") {
                            injected = true
                            view.evaluateJavascript(script, null)
                        }
                    }

                    /** Intercepte le résultat et limite la navigation au site de la galerie. */
                    override fun shouldOverrideUrlLoading(
                        view: WebView,
                        request: WebResourceRequest
                    ): Boolean {
                        val url = request.url
                        if (url.scheme == "qurancaption-templates") {
                            finish(url.getQueryParameter("data") ?: "[]")
                            return true
                        }
                        return url.scheme != "https" || url.host != "quranthumbnails.com"
                    }

                    /** Libère la WebView lorsque le document principal ne peut pas être chargé. */
                    override fun onReceivedError(
                        view: WebView,
                        request: WebResourceRequest,
                        error: WebResourceError
                    ) {
                        if (request.isForMainFrame) finish("[]")
                    }
                }
                addContentView(view, ViewGroup.LayoutParams(1440, 1000))
                handler.postDelayed({ finish("[]") }, 45_000)
                view.loadUrl("https://quranthumbnails.com/")
            } catch (_: Exception) {
                finish("[]")
            }
        }
        latch.await(50, TimeUnit.SECONDS)
        return result
    }

    /**
     * Exécute une commande FFmpegKit transmise par Rust.
     *
     * @param arguments Arguments FFmpeg sans le nom du binaire.
     * @return Résultat JSON contenant le code de retour et les logs.
     */
    @Keep
    fun nativeFfmpegExecute(arguments: Array<String>): String {
        val session = FFmpegKit.executeWithArguments(arguments)
        return JSONObject()
            .put("code", session.returnCode?.value ?: -1)
            .put("output", session.output.orEmpty())
            .put("failureStackTrace", session.failStackTrace.orEmpty())
            .toString()
    }
}

private class LocalMediaWebViewClient(private val delegate: WebViewClient) : WebViewClient() {
    /** Intercepte les médias locaux sans copier leur contenu complet dans le tas Java. */
    override fun shouldInterceptRequest(
        view: WebView,
        request: WebResourceRequest
    ): WebResourceResponse? {
        return try {
            streamLocalMedia(request) ?: delegate.shouldInterceptRequest(view, request)
        } catch (_: OutOfMemoryError) {
            Logger.error("Unable to intercept WebView request: insufficient memory")
            null
        }
    }

    /** Délègue la validation des navigations au client Tauri. */
    override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
        return delegate.shouldOverrideUrlLoading(view, request)
    }

    /** Délègue le début du chargement au client Tauri. */
    override fun onPageStarted(view: WebView, url: String, favicon: Bitmap?) {
        delegate.onPageStarted(view, url, favicon)
    }

    /** Préserve l’URL utilisée par Wry pour les commandes lors des navigations internes. */
    override fun doUpdateVisitedHistory(view: WebView, url: String, isReload: Boolean) {
        delegate.doUpdateVisitedHistory(view, url, isReload)
    }

    /** Délègue la fin du chargement au client Tauri. */
    override fun onPageFinished(view: WebView, url: String) {
        delegate.onPageFinished(view, url)
    }

    /** Délègue les erreurs de chargement au client Tauri. */
    override fun onReceivedError(
        view: WebView,
        request: WebResourceRequest,
        error: WebResourceError
    ) {
        delegate.onReceivedError(view, request, error)
    }

    /**
     * Sert un média ou une police locale par flux, avec prise en charge des plages HTTP.
     *
     * @param request Requête WebView ciblant une URL asset locale.
     * @return Réponse de streaming, ou null si la requête ne cible pas un média local.
     */
    private fun streamLocalMedia(request: WebResourceRequest): WebResourceResponse? {
        if (request.isForMainFrame || request.url.host != "asset.localhost") return null

        val path = Uri.decode(request.url.encodedPath?.removePrefix("/") ?: return null)
        val file = File(path)
        val mimeType = MEDIA_MIME_TYPES[file.extension.lowercase()] ?: return null
        // Une plage suffixe (bytes=-N) déclenche une requête CORS préalable dans Chromium.
        if (request.method == "OPTIONS") {
            return WebResourceResponse("text/plain", "UTF-8", 204, "No Content", mapOf(
                "Access-Control-Allow-Origin" to APP_ORIGIN,
                "Access-Control-Allow-Methods" to "GET, HEAD",
                "Access-Control-Allow-Headers" to "Range"
            ), ByteArrayInputStream(ByteArray(0)))
        }
        if (request.method != "GET" && request.method != "HEAD") return null
        if (!file.isFile) return null

        return try {
            val fileLength = file.length()
            if (fileLength <= 0) return null

            var start = 0L
            var end = fileLength - 1
            var statusCode = 200
            var reasonPhrase = "OK"
            val rangeHeader = request.requestHeaders.entries
                .firstOrNull { it.key.equals("Range", ignoreCase = true) }
                ?.value
            if (rangeHeader != null) {
                val range = rangeHeader.takeIf { it.startsWith("bytes=") && ',' !in it }
                    ?.removePrefix("bytes=")
                    ?: return rangeNotSatisfiable(fileLength)
                val bounds = range.split('-', limit = 2)
                val requestedStart = bounds.getOrNull(0)?.toLongOrNull()
                val requestedEnd = bounds.getOrNull(1)?.toLongOrNull()
                if (requestedStart == null && requestedEnd != null) {
                    start = (fileLength - requestedEnd).coerceAtLeast(0)
                } else if (requestedStart != null) {
                    start = requestedStart
                    end = requestedEnd?.coerceAtMost(end) ?: end
                } else {
                    return rangeNotSatisfiable(fileLength)
                }

                if (start >= fileLength || end < start) return rangeNotSatisfiable(fileLength)
                statusCode = 206
                reasonPhrase = "Partial Content"
            }

            // WebView calcule Content-Length à partir du flux et de la plage.
            val headers = mutableMapOf(
                "Cache-Control" to "no-store",
                "Accept-Ranges" to "bytes",
                "Access-Control-Allow-Origin" to APP_ORIGIN
            )
            if (statusCode == 206) {
                headers["Content-Range"] = "bytes $start-$end/$fileLength"
                headers["Access-Control-Expose-Headers"] = "Content-Range"
            }

            val stream = if (request.method == "HEAD") {
                ByteArrayInputStream(ByteArray(0))
            } else {
                val descriptor = ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY)
                // Chromium avance lui-même jusqu'au premier octet demandé par Range.
                AssetFileDescriptor(descriptor, 0, end + 1).createInputStream()
            }
            WebResourceResponse(mimeType, null, statusCode, reasonPhrase, headers, stream)
        } catch (_: Exception) {
            // Ne pas retenter la lecture du fichier entier par le pont JNI.
            WebResourceResponse("text/plain", "UTF-8", 500, "Read Error",
                mapOf("Access-Control-Allow-Origin" to APP_ORIGIN), ByteArrayInputStream(ByteArray(0)))
        }
    }

    /** Retourne une réponse HTTP indiquant qu'une plage de fichier est invalide. */
    private fun rangeNotSatisfiable(fileLength: Long): WebResourceResponse {
        return WebResourceResponse(
            "text/plain",
            "UTF-8",
            416,
            "Range Not Satisfiable",
            mapOf("Content-Range" to "bytes */$fileLength", "Access-Control-Allow-Origin" to APP_ORIGIN),
            ByteArrayInputStream(ByteArray(0))
        )
    }

    private companion object {
        private const val APP_ORIGIN = "http://tauri.localhost"
        private val MEDIA_MIME_TYPES = mapOf(
            "jpg" to "image/jpeg",
            "jpeg" to "image/jpeg",
            "png" to "image/png",
            "webp" to "image/webp",
            "gif" to "image/gif",
            "avif" to "image/avif",
            "bmp" to "image/bmp",
            "ttf" to "font/ttf",
            "otf" to "font/otf",
            "woff" to "font/woff",
            "woff2" to "font/woff2",
            "aac" to "audio/aac",
            "avi" to "video/x-msvideo",
            "flac" to "audio/flac",
            "flv" to "video/x-flv",
            "m4a" to "audio/mp4",
            "mkv" to "video/x-matroska",
            "mov" to "video/quicktime",
            "mp3" to "audio/mpeg",
            "mp4" to "video/mp4",
            "ogg" to "audio/ogg",
            "opus" to "audio/ogg",
            "wav" to "audio/wav",
            "webm" to "video/webm"
        )
    }
}

@UnstableApi
@Keep
interface AudioBridge {
    /** Vérifie le profil et les dimensions avant de confier un flux 8 bits au pilote Android. */
    @Keep
    fun nativeCanDecode(mime: String, profile: String, width: Int, height: Int): Boolean {
        if (Build.VERSION.SDK_INT < 29) return false
        val level = when (mime to profile) {
            "video/avc" to "Baseline", "video/avc" to "Constrained Baseline" -> CodecProfileLevel.AVCProfileBaseline
            "video/avc" to "Main" -> CodecProfileLevel.AVCProfileMain
            "video/avc" to "High" -> CodecProfileLevel.AVCProfileHigh
            "video/hevc" to "Main" -> CodecProfileLevel.HEVCProfileMain
            else -> return false
        }
        return runCatching {
            val format = MediaFormat.createVideoFormat(mime, width, height)
            format.setInteger(MediaFormat.KEY_PROFILE, level)
            val codecs = MediaCodecList(MediaCodecList.REGULAR_CODECS)
            val name = codecs.findDecoderForFormat(format) ?: return false
            codecs.codecInfos.any { it.name == name && !it.isEncoder && it.isHardwareAccelerated }
        }.getOrDefault(false)
    }

    /** Partage le pont JNI avec les flux audio de segmentation de l'activité. */
    @Keep
    fun nativeCodec(request: String): String = RenderCodecs.execute(request)

    /** Charge la piste audio, la vidéo étant décodée par le compositeur. */
    @Keep
    fun nativeAudioLoad(id: Long, path: String, positionMs: Long, speed: Float, volume: Float) =
        NativeAudioPlayer.load(id, path, positionMs, speed, volume)

    /** Transmet la lecture audio JNI au lecteur Media3. */
    @Keep
    fun nativeAudioPlay(id: Long) = NativeAudioPlayer.update(id) { play() }

    /** Transmet la pause audio JNI au lecteur Media3. */
    @Keep
    fun nativeAudioPause(id: Long) = NativeAudioPlayer.update(id) { pause() }

    /** Transmet le seek audio JNI au lecteur Media3. */
    @Keep
    fun nativeAudioSeek(id: Long, positionMs: Long) =
        NativeAudioPlayer.update(id) { seekTo(positionMs.coerceAtLeast(0)) }

    /** Transmet les gains gauche et droit au lecteur Media3. */
    @Keep
    fun nativeAudioSetGains(id: Long, left: Float, right: Float) = NativeAudioPlayer.setGains(id, left, right)

    /** Retourne l'état Media3 au code Rust. */
    @Keep
    fun nativeAudioGetState(id: Long): LongArray = NativeAudioPlayer.getState(id)

    /** Transmet la libération audio JNI au lecteur Media3. */
    @Keep
    fun nativeAudioRelease(id: Long) = NativeAudioPlayer.release(id)
}

@UnstableApi
internal object NativeAudioPlayer {
    private val mainHandler = Handler(Looper.getMainLooper())
    private var applicationContext: Context? = null
    private val sessions = mutableMapOf<Long, AudioSession>()

    /**
     * Initialise le contexte utilisé par le lecteur Media3.
     *
     * @param context Contexte Android courant.
     */
    fun initialize(context: Context) {
        applicationContext = context.applicationContext
    }

    /**
     * Prépare un clip dans sa propre session Media3 sur le thread principal.
     *
     * @param id Identifiant propre à cette lecture du clip.
     * @param path Chemin absolu du fichier audio.
     * @param positionMs Position initiale en millisecondes.
     * @param speed Vitesse de lecture.
     * @param volume Gain compris entre 0 et 2.
     */
    fun load(id: Long, path: String, positionMs: Long, speed: Float, volume: Float) {
        mainHandler.post {
            sessions.remove(id)?.player?.release()
            val context = requireNotNull(applicationContext)
            val gain = StereoGain()
            val renderers = object : DefaultRenderersFactory(context) {
                /** Intercale le gain du clip dans la chaîne PCM de ce lecteur. */
                override fun buildAudioSink(context: Context, enableFloatOutput: Boolean,
                                            enableAudioTrackPlaybackParams: Boolean): AudioSink =
                    DefaultAudioSink.Builder(context).setAudioProcessors(arrayOf(gain)).build()
            }
            // Sans index utilisable (AAC ADTS, certains MP3), Media3 ramène le saut à zéro.
            // Estimer la position par le débit seulement si le fichier local le nécessite.
            val extractors = DefaultExtractorsFactory().setConstantBitrateSeekingEnabled(true)
            val sources = DefaultMediaSourceFactory(context, extractors)
            val player = ExoPlayer.Builder(context, renderers, sources).build()
            player.trackSelectionParameters = player.trackSelectionParameters.buildUpon()
                .setTrackTypeDisabled(androidx.media3.common.C.TRACK_TYPE_VIDEO, true)
                .build()
            val session = AudioSession(player, gain)
            sessions[id] = session
            player.setPlaybackSpeed(speed)
            gain.gains = volume to volume
            player.setMediaItem(MediaItem.fromUri(Uri.fromFile(File(path))), positionMs.coerceAtLeast(0))
            player.prepare()
        }
    }

    /** Applique une commande au lecteur du clip identifié. */
    fun update(id: Long, command: ExoPlayer.() -> Unit) {
        mainHandler.post { sessions[id]?.player?.let(command) }
    }

    /** Modifie le gain de la session, y compris au-delà de 100 %. */
    fun setGains(id: Long, left: Float, right: Float) {
        mainHandler.post { sessions[id]?.gain?.gains = left to right }
    }

    /** Retourne la position, la lecture et la fin de la session identifiée. */
    fun getState(id: Long): LongArray {
        return runOnMainThread {
            val player = sessions[id]?.player
            longArrayOf(
                player?.currentPosition?.coerceAtLeast(0) ?: 0,
                if (player?.isPlaying == true) 1 else 0,
                if (player?.playbackState == Player.STATE_ENDED || player?.playerError != null) 1 else 0
            )
        }
    }

    /** Libère seulement le lecteur du clip qui a quitté la plage audible. */
    fun release(id: Long) {
        mainHandler.post { sessions.remove(id)?.player?.release() }
    }

    private class AudioSession(val player: ExoPlayer, val gain: StereoGain)

    /** Applique la balance avant la sortie audio, y compris aux récitations mono. */
    private class StereoGain : BaseAudioProcessor() {
        @Volatile var gains = 1f to 1f

        /** Accepte les échantillons PCM 16 bits fournis par la chaîne Media3. */
        override fun onConfigure(input: AudioProcessor.AudioFormat): AudioProcessor.AudioFormat {
            if (input.encoding != androidx.media3.common.C.ENCODING_PCM_16BIT)
                throw AudioProcessor.UnhandledAudioFormatException(input)
            return AudioProcessor.AudioFormat(input.sampleRate, maxOf(2, input.channelCount), input.encoding)
        }

        /** Multiplie chaque paire de canaux et sature à la limite du PCM signé. */
        override fun queueInput(input: ByteBuffer) {
            val (left, right) = gains
            val channels = inputAudioFormat.channelCount
            val out = replaceOutputBuffer(input.remaining() * if (channels == 1) 2 else 1)
            while (input.hasRemaining()) {
                val a = input.short
                val b = if (channels == 1) a else input.short
                out.putShort(sample(a, left))
                out.putShort(sample(b, right))
                for (i in 2 until channels) out.putShort(sample(input.short, (left + right) / 2))
            }
            out.flip()
        }

        /** Borne l'amplitude après amplification. */
        private fun sample(value: Short, gain: Float): Short =
            (value * gain).roundToInt().coerceIn(-32768, 32767).toShort()
    }

    /**
     * Exécute une lecture d'état sur le thread principal Media3.
     *
     * @param block Lecture d'état à exécuter.
     * @return Valeur retournée par la lecture.
     */
    private fun <T> runOnMainThread(block: () -> T): T {
        if (Looper.myLooper() == Looper.getMainLooper()) return block()

        val latch = CountDownLatch(1)
        var result: Result<T>? = null
        mainHandler.post {
            result = runCatching(block)
            latch.countDown()
        }
        check(latch.await(1, TimeUnit.SECONDS)) { "Timed out while reading Media3 state" }
        return requireNotNull(result).getOrThrow()
    }
}
