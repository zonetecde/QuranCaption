package com.qurancaption.androidmedia

import android.Manifest
import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.ContentValues
import android.content.Intent
import android.graphics.Color
import android.media.MediaScannerConnection
import android.net.Uri
import android.os.Build
import android.os.CancellationSignal
import android.os.Environment
import android.provider.DocumentsContract
import android.provider.MediaStore
import android.provider.OpenableColumns
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import android.graphics.Bitmap
import android.view.PixelCopy
import java.io.ByteArrayOutputStream
import android.view.Gravity
import android.view.Surface
import android.view.SurfaceHolder
import android.view.SurfaceView
import android.widget.FrameLayout
import android.view.WindowManager
import android.webkit.MimeTypeMap
import androidx.activity.result.ActivityResult
import androidx.core.content.FileProvider
import androidx.core.view.WindowInsetsControllerCompat
import app.tauri.Logger
import app.tauri.annotation.ActivityCallback
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.Permission
import app.tauri.annotation.PermissionCallback
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import com.google.android.play.core.splitinstall.SplitInstallManagerFactory
import com.google.android.play.core.splitinstall.SplitInstallException
import com.google.android.play.core.splitinstall.model.SplitInstallErrorCode
import com.google.android.play.core.splitinstall.SplitInstallRequest
import com.google.android.play.core.splitinstall.SplitInstallStateUpdatedListener
import com.google.android.play.core.splitinstall.model.SplitInstallSessionStatus
import app.tauri.plugin.Plugin
import app.tauri.PermissionState
import com.arthenica.ffmpegkit.FFmpegKit
import com.arthenica.ffmpegkit.FFmpegKitConfig
import com.arthenica.ffmpegkit.FFmpegSession
import com.arthenica.ffmpegkit.FFmpegSessionCompleteCallback
import com.arthenica.ffmpegkit.FFprobeKit
import com.arthenica.ffmpegkit.SessionState
import java.io.BufferedInputStream
import java.io.BufferedOutputStream
import java.io.ByteArrayInputStream
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.io.InputStream
import java.io.OutputStream
import java.security.KeyStore
import java.util.Locale
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicReference
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import kotlin.concurrent.thread
import org.json.JSONObject

@InvokeArg
class WordAlignmentArgs {
    lateinit var root: String
    lateinit var audio: String
    lateinit var words: String
}

@InvokeArg
class RecitationArgs {
    var letters: Boolean = false
    var madd: Boolean = false
    lateinit var root: String
    lateinit var audio: String
}

@InvokeArg
class PreviewRect {
    var x: Int = 0
    var y: Int = 0
    var width: Int = 0
    var height: Int = 0
}

@InvokeArg
class StartFfmpegArgs {
    lateinit var arguments: Array<String>
    var streaming: Boolean = false
}

@InvokeArg
class FfmpegSessionArgs {
    var sessionId: Long = 0
}

@InvokeArg
class ExecuteFfprobeArgs {
    lateinit var arguments: Array<String>
}

@InvokeArg
class ExportDestinationArgs {
    var folder: String? = null
}

@InvokeArg
class PublishFileArgs {
    var folder: String? = null
    lateinit var sourcePath: String
    lateinit var destinationUri: String
}

@InvokeArg
class SaveDownloadFileArgs {
    var folder: String? = null
    lateinit var fileName: String
    lateinit var content: String
}

@InvokeArg
class OpenUriArgs {
    lateinit var uri: String
    lateinit var mimeType: String
}

@InvokeArg
class ImportUriArgs {
    lateinit var uri: String
    lateinit var destinationDir: String
}

@InvokeArg
class KeepScreenOnArgs {
    var enabled: Boolean = false
}

@InvokeArg
class StartExportServiceArgs {
    lateinit var exportId: String
    lateinit var fileName: String
    lateinit var state: String
    lateinit var stateLabels: String
    lateinit var capturingHint: String
    lateinit var backgroundHint: String
    lateinit var completionHint: String
    lateinit var cancelLabel: String
    lateinit var cancellingLabel: String
    lateinit var channelName: String
}

@InvokeArg
class UpdateExportServiceArgs {
    lateinit var exportId: String
    lateinit var state: String
    var progress: Int = 0
}

@InvokeArg
class ExportServiceArgs {
    lateinit var exportId: String
}

@InvokeArg
class SecureValueArgs {
    lateinit var key: String
    lateinit var value: String
}

@InvokeArg
class SecureKeyArgs {
    lateinit var key: String
}

/** Une seule réponse par appel, même si le fournisseur revient après le délai d'inactivité. */
class ExportTransfer(private val idleMs: Long) {
    private val done = CountDownLatch(1)
    private var lastProgress = System.nanoTime()
    private val cleanup = AtomicReference<(() -> Unit)?>(null)

    /** Le droit de suppression ne concerne que le document créé par cet appel. */
    fun created(discard: () -> Unit) {
        cleanup.set(discard)
        progress()
    }

    /** Le minuteur et le fournisseur tardif ne doivent pas supprimer deux fois la même URI. */
    fun discard() {
        cleanup.getAndSet(null)?.let { runCatching(it) }
    }

    /** Une écriture réussie renouvelle le délai, sans limite sur la durée totale. */
    @Synchronized
    fun progress() {
        check(done.count != 0L) { "Android export provider timeout" }
        lastProgress = System.nanoTime()
    }

    /** Arrête la copie au retour d'une écriture restée bloquée au-delà du délai. */
    fun copy(input: InputStream, output: OutputStream, bufferSize: Int) {
        val bytes = ByteArray(bufferSize)
        progress()
        while (true) {
            val count = input.read(bytes)
            if (count < 0) return
            check(done.count != 0L) { "Android export provider timeout" }
            output.write(bytes, 0, count)
            progress()
        }
    }

    /** Seul le premier des deux threads peut terminer la demande. */
    @Synchronized
    fun finish(): Boolean {
        if (done.count == 0L) return false
        done.countDown()
        return true
    }

    /** Attend la fin du transfert ou prend la main si la progression s'arrête. */
    fun timedOut(): Boolean {
        val limit = TimeUnit.MILLISECONDS.toNanos(idleMs)
        var remaining = limit
        while (!done.await(remaining, TimeUnit.NANOSECONDS)) {
            synchronized(this) {
                remaining = limit - (System.nanoTime() - lastProgress)
                if (remaining <= 0) return finish()
            }
        }
        return false
    }
}

interface PreviewSurface {
    /** Transmet la surface au processus vidéo pendant la durée de vie du holder. */
    fun previewSurface(surface: Surface?)
}

@TauriPlugin(permissions = [
    Permission(strings = [Manifest.permission.WRITE_EXTERNAL_STORAGE], alias = "downloads")
])
class AndroidMediaPlugin(activity: Activity) : Plugin(activity) {
    private val hostActivity = activity

    /** Paramètres de la consultation ou de l'installation du module. */
    @InvokeArg
    class RecitationInstallArgs {
        var checkOnly: Boolean = false
    }

    /** Demande uniquement à Play les bibliothèques exécutables de reconnaissance. */
    @Command
    fun prepareRecitation(invoke: Invoke) {
        /** Distingue une distribution incomplète des incidents temporaires de Play. */
        fun report(state: String) = invoke.resolve(JSObject().apply { put("state", state) })
        /** Seules les erreurs réseau, de stockage ou de session sont récupérables ici. */
        fun failure(code: Int): String = when (code) {
            SplitInstallErrorCode.INSUFFICIENT_STORAGE -> "storage"
            SplitInstallErrorCode.NETWORK_ERROR, SplitInstallErrorCode.ACTIVE_SESSIONS_LIMIT_EXCEEDED,
            SplitInstallErrorCode.SERVICE_DIED, SplitInstallErrorCode.INTERNAL_ERROR -> "retry"
            else -> "module"
        }
        val info = hostActivity.packageManager.getApplicationInfo(hostActivity.packageName, android.content.pm.PackageManager.GET_META_DATA)
        if (info.metaData?.getBoolean("com.qurancaption.recitation.enabled") != true) {
            report("module")
            return
        }
        if (info.metaData?.getBoolean("com.qurancaption.recitation.bundled") == true &&
            info.flags and android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE != 0) {
            report("ready")
            return
        }
        val manager = SplitInstallManagerFactory.create(hostActivity)
        if ("recitation" in manager.installedModules) {
            report("ready")
            return
        }
        if (invoke.parseArgs(RecitationInstallArgs::class.java).checkOnly) {
            report("missing")
            return
        }
        lateinit var listener: SplitInstallStateUpdatedListener
        val finished = java.util.concurrent.atomic.AtomicBoolean()
        /** Termine une seule fois et libère l’écouteur Play. */
        fun finish(error: String?) {
            if (!finished.compareAndSet(false, true)) return
            manager.unregisterListener(listener)
            report(error ?: "ready")
        }
        listener = SplitInstallStateUpdatedListener { state ->
            if ("recitation" in state.moduleNames()) {
                when (state.status()) {
                    SplitInstallSessionStatus.INSTALLED -> finish(null)
                    SplitInstallSessionStatus.FAILED -> finish(failure(state.errorCode()))
                    SplitInstallSessionStatus.CANCELED -> finish("retry")
                    SplitInstallSessionStatus.REQUIRES_USER_CONFIRMATION ->
                        if (!manager.startConfirmationDialogForResult(state, hostActivity, 7061)) finish("retry")
                }
            }
        }
        manager.registerListener(listener)
        manager.startInstall(SplitInstallRequest.newBuilder().addModule("recitation").build())
            .addOnFailureListener { finish(failure((it as? SplitInstallException)?.errorCode ?: 0)) }
            .addOnSuccessListener { if (it == 0) finish(null) }
    }

    /** Appelle le module facultatif hors du thread d’interface. */
    @Command
    fun alignRecitation(invoke: Invoke) {
        val args = invoke.parseArgs(RecitationArgs::class.java)
        streamingExecutor.execute {
            try {
                val aligner = hostActivity.classLoader.loadClass("com.qurancaption.recitation.Aligner")
                val result = aligner.getMethod("run", String::class.java, String::class.java,
                    Boolean::class.javaPrimitiveType, Boolean::class.javaPrimitiveType)
                    .invoke(null, args.root, args.audio, args.letters, args.madd) as String
                invoke.resolve(JSObject().apply { put("segmentsJson", result) })
            } catch (error: Throwable) {
                invoke.reject((error.cause ?: error).toString())
            }
        }
    }
    /** Vérifie le symbole du moteur sans initialiser le modèle. */
    @Command
    fun wordAlignmentAvailable(invoke: Invoke) {
        streamingExecutor.execute {
            val available = runCatching {
                val aligner = hostActivity.classLoader.loadClass("com.qurancaption.recitation.Aligner")
                aligner.getMethod("supportsWordAlignment").invoke(null) == true
            }.getOrDefault(false)
            invoke.resolve(JSObject().apply { put("available", available) })
        }
    }

    /** Aligne un passage dans le même module facultatif que la segmentation. */
    @Command
    fun alignWords(invoke: Invoke) {
        val args = invoke.parseArgs(WordAlignmentArgs::class.java)
        streamingExecutor.execute {
            try {
                val aligner = hostActivity.classLoader.loadClass("com.qurancaption.recitation.Aligner")
                val result = aligner.getMethod("alignWords", String::class.java, String::class.java, String::class.java)
                    .invoke(null, args.root, args.audio, args.words) as String
                invoke.resolve(JSObject().apply { put("json", result) })
            } catch (error: Throwable) {
                invoke.reject((error.cause ?: error).toString())
            }
        }
    }

    private var previewWebView: android.webkit.WebView? = null
    private var previewView: SurfaceView? = null
    private var previousBackground: android.graphics.drawable.Drawable? = null

    /** Garde la WebView créée par Tauri dans la même Activity. */
    override fun load(webView: android.webkit.WebView) {
        previewWebView = webView
    }

    /** Le retour de l'appel avec null garantit la fin des accès à l'ancienne cible. */
    private fun nativeSurface(surface: Surface?) = (hostActivity as PreviewSurface).previewSurface(surface)

    private val callbacks = object : SurfaceHolder.Callback {
        /** Transmet la référence uniquement pendant la durée de vie du holder. */
        override fun surfaceCreated(holder: SurfaceHolder) {
            hostActivity.getSharedPreferences("crash-reports", android.content.Context.MODE_PRIVATE)
                .edit().putInt("previewPid", android.os.Process.myPid())
                .putLong("previewStarted", System.currentTimeMillis()).apply()
            nativeSurface(holder.surface)
        }

        /** Recalcule la zone visible après rotation ou changement de densité. */
        override fun surfaceChanged(holder: SurfaceHolder, format: Int, width: Int, height: Int) {
            previewWebView?.evaluateJavascript("window.dispatchEvent(new Event('qc-android-surface'))", null)
        }

        /** Attend la libération synchrone de la swapchain avant de rendre la main. */
        override fun surfaceDestroyed(holder: SurfaceHolder) {
            nativeSurface(null)
            hostActivity.getSharedPreferences("crash-reports", android.content.Context.MODE_PRIVATE)
                .edit().remove("previewPid").remove("previewStarted").apply()
        }
    }

    /**
     * Copie uniquement la surface vidéo, sans inclure les panneaux ni les autres applications.
     * @param invoke Demande de capture PNG pour la pipette.
     */
    @Command
    fun capturePreview(invoke: Invoke) {
        hostActivity.runOnUiThread {
            try {
                val view = requireNotNull(previewView)
                check(view.holder.surface.isValid && view.width > 0 && view.height > 0)
                val image = Bitmap.createBitmap(view.width, view.height, Bitmap.Config.ARGB_8888)
                PixelCopy.request(view, image, { status ->
                    if (status != PixelCopy.SUCCESS) {
                        image.recycle()
                        invoke.reject("PixelCopy: $status")
                    } else {
                        kotlin.concurrent.thread(name = "qc-preview-image") {
                            try {
                                val data = ByteArrayOutputStream()
                                check(image.compress(Bitmap.CompressFormat.PNG, 100, data))
                                val encoded = Base64.encodeToString(data.toByteArray(), Base64.NO_WRAP)
                                invoke.resolve(JSObject().apply { put("image", encoded) })
                            } catch (error: Exception) {
                                reject(invoke, "capturePreview", error)
                            } finally {
                                image.recycle()
                            }
                        }
                    }
                }, view.handler)
            } catch (error: Exception) {
                reject(invoke, "capturePreview", error)
            }
        }
    }

    /** Place la surface sous la WebView en pixels physiques relatifs à la vue de contenu. */
    @Command
    fun positionPreview(invoke: Invoke) {
        val rect = invoke.parseArgs(PreviewRect::class.java)
        hostActivity.runOnUiThread {
            try {
                val web = requireNotNull(previewWebView)
                val root = hostActivity.findViewById<FrameLayout>(android.R.id.content)
                if (rect.width == 0 || rect.height == 0) {
                    removePreview()
                } else {
                    val origin = IntArray(2)
                    val content = IntArray(2)
                    web.getLocationInWindow(origin)
                    root.getLocationInWindow(content)
                    val layout = FrameLayout.LayoutParams(rect.width, rect.height, Gravity.TOP or Gravity.LEFT)
                    layout.leftMargin = origin[0] - content[0] + rect.x
                    layout.topMargin = origin[1] - content[1] + rect.y
                    val current = previewView
                    if (current == null) {
                        previousBackground = web.background
                        web.setBackgroundColor(Color.TRANSPARENT)
                        val view = SurfaceView(hostActivity)
                        view.setZOrderOnTop(false)
                        view.holder.addCallback(callbacks)
                        previewView = view
                        root.addView(view, 0, layout)
                    } else {
                        current.layoutParams = layout
                    }
                }
                invoke.resolve()
            } catch (error: Exception) {
                reject(invoke, "SurfaceView", error)
            }
        }
    }

    /** Libère la vue sur le thread principal. */
    private fun removePreview() {
        val view = previewView ?: return
        (view.parent as? android.view.ViewGroup)?.removeView(view)
        view.holder.removeCallback(callbacks)
        nativeSurface(null)
        previewView = null
        previewWebView?.background = previousBackground
        previousBackground = null
    }

    /** Suspend la présentation en arrière-plan. */
    override fun onPause() {
        previewView?.visibility = android.view.View.INVISIBLE
    }

    /** Le holder recréé réactive la présentation. */
    override fun onResume() {
        previewView?.visibility = android.view.View.VISIBLE
    }

    /** Ne conserve pas de vue d'une Activity détruite. */
    override fun onDestroy() {
        removePreview()
        previewWebView = null
        streamingExecutor.shutdown()
    }

    /** Copie les deux sources de test du paquet dans le cache privé de cette application. */
    @Command
    fun previewPipe(invoke: Invoke) {
        val name = FFmpegKitConfig.registerNewFFmpegPipe(hostActivity)
        if (name == null) invoke.reject("FFmpegKit FIFO")
        else invoke.resolve(JSObject().apply { put("path", name) })
    }



    // Les sondes et décodages successifs peuvent évincer un export actif de l'historique FFmpegKit.
    private val ffmpegSessions = ConcurrentHashMap<Long, Pair<FFmpegSession, Int>>()
    // Les FIFO se bloquent mutuellement si un décodeur actif prive son consommateur d'un thread.
    private val streamingExecutor = Executors.newCachedThreadPool()
    private val securePreferences by lazy {
        hostActivity.getSharedPreferences(SECURE_PREFERENCES_NAME, Activity.MODE_PRIVATE)
    }

    init {
        hostActivity.window.navigationBarColor = Color.BLACK
        WindowInsetsControllerCompat(hostActivity.window, hostActivity.window.decorView)
            .isAppearanceLightNavigationBars = false
    }

    /**
     * Démarre FFmpegKit sur son exécuteur asynchrone et renvoie immédiatement l'identifiant.
     *
     * @param invoke Appel Tauri contenant la liste des arguments FFmpeg sans nom de binaire.
     */
    @Command
    fun startFfmpeg(invoke: Invoke) {
        try {
            val args = invoke.parseArgs(StartFfmpegArgs::class.java)
            require(args.arguments.isNotEmpty()) { "FFmpeg arguments cannot be empty" }

            val done = FFmpegSessionCompleteCallback { }
            val session = if (args.streaming) {
                FFmpegKit.executeWithArgumentsAsync(args.arguments, done, streamingExecutor)
            } else {
                FFmpegKit.executeWithArgumentsAsync(args.arguments, done)
            }
            ffmpegSessions[session.sessionId] = session to 0
            invoke.resolve(
                JSObject().apply {
                    put("sessionId", session.sessionId)
                }
            )
        } catch (error: Exception) {
            reject(invoke, "Failed to start FFmpeg", error)
        }
    }

    /**
     * Retourne un instantané non bloquant de l'état et de la progression FFmpegKit.
     *
     * Seules les nouvelles lignes de log sont renvoyées à chaque interrogation.
     *
     * @param invoke Appel Tauri contenant l'identifiant de session.
     */
    @Command
    fun pollFfmpeg(invoke: Invoke) {
        try {
            val args = invoke.parseArgs(FfmpegSessionArgs::class.java)
            val active = ffmpegSessions[args.sessionId]
            val session = active?.first ?: (FFmpegKitConfig.getSession(args.sessionId) as? FFmpegSession)
            if (session == null) {
                invoke.reject("Unknown FFmpeg session: ${args.sessionId}")
                return
            }

            val state = session.state
            val isTerminal = state == SessionState.COMPLETED || state == SessionState.FAILED
            val returnCode = session.returnCode?.value
            val fullOutput = session.output.orEmpty()
            val outputOffset = (active?.second ?: 0)
                .coerceAtMost(fullOutput.length)
            val output = fullOutput.substring(outputOffset)
            if (isTerminal) {
                ffmpegSessions.remove(session.sessionId)
            } else {
                ffmpegSessions.replace(session.sessionId, session to fullOutput.length)
            }
            invoke.resolve(
                JSObject().apply {
                    put("sessionId", session.sessionId)
                    put("state", state.name)
                    put("returnCode", returnCode ?: JSONObject.NULL)
                    put("output", output)
                    put(
                        "failureStackTrace",
                        if (isTerminal) session.failStackTrace.orEmpty() else ""
                    )
                    put("timeMs", session.lastReceivedStatistics?.time ?: 0.0)
                }
            )
        } catch (error: Exception) {
            reject(invoke, "Failed to poll FFmpeg", error)
        }
    }

    /**
     * Annule une session FFmpegKit encore suivie par l'application.
     *
     * @param invoke Appel Tauri contenant l'identifiant de session.
     */
    @Command
    fun cancelFfmpeg(invoke: Invoke) {
        try {
            val args = invoke.parseArgs(FfmpegSessionArgs::class.java)
            val sessionExists = ffmpegSessions.remove(args.sessionId) != null
            if (sessionExists) {
                FFmpegKit.cancel(args.sessionId)
            }
            invoke.resolve(
                JSObject().apply {
                    put("cancelled", sessionExists)
                }
            )
        } catch (error: Exception) {
            reject(invoke, "Failed to cancel FFmpeg", error)
        }
    }

    /**
     * Exécute FFprobeKit hors du thread principal pour lire les métadonnées de tout codec inclus.
     *
     * @param invoke Appel Tauri contenant les arguments FFprobe sans nom de binaire.
     */
    @Command
    fun executeFfprobe(invoke: Invoke) {
        val args = try {
            invoke.parseArgs(ExecuteFfprobeArgs::class.java)
        } catch (error: Exception) {
            reject(invoke, "Failed to parse FFprobe arguments", error)
            return
        }

        runInBackground(invoke, "Failed to execute FFprobe") {
            val session = FFprobeKit.executeWithArguments(args.arguments)
            val failure = session.failStackTrace.orEmpty()
            JSObject().apply {
                put("success", session.returnCode?.value == 0)
                put(
                    "output",
                    if (failure.isBlank()) session.output.orEmpty()
                    else "${session.output.orEmpty()}\n$failure"
                )
            }
        }
    }

    /** Vérifie le droit d’écriture persisté sans créer de document public.
     * @param invoke Dossier choisi pour la vidéo, ou téléchargements par défaut.
     */
    @Command
    fun checkExportDestination(invoke: Invoke) {
        if (!ensureDownloadsPermission(invoke)) return
        runProvider(invoke, "Failed to check export folder", 30_000) { _, signal ->
            val folder = invoke.parseArgs(ExportDestinationArgs::class.java).folder
            if (folder?.startsWith("content://") == true) {
                val tree = Uri.parse(folder)
                val resolver = hostActivity.contentResolver
                val parent = DocumentsContract.buildDocumentUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree))
                val flags = DocumentsContract.Document.COLUMN_FLAGS
                val allowed = resolver.persistedUriPermissions.any { it.uri == tree && it.isWritePermission }
                check(allowed) { "Folder access denied" }
                resolver.query(parent, arrayOf(flags), null, null, null, signal)?.use { cursor ->
                    check(cursor.moveToFirst()) { "Export folder not found" }
                    if (!cursor.isNull(0)) {
                        check((cursor.getInt(0) and DocumentsContract.Document.FLAG_DIR_SUPPORTS_CREATE) != 0) {
                            "Folder access denied"
                        }
                    }
                }
            }
            JSObject()
        }
    }

    /**
     * Publie un fichier local dans Download sans charger son contenu en mémoire.
     *
     * @param invoke Appel Tauri contenant le chemin source et le nom de destination.
     */
    @Command
    fun publishFile(invoke: Invoke) {
        if (!ensureDownloadsPermission(invoke)) return
        val args = try {
            invoke.parseArgs(PublishFileArgs::class.java)
        } catch (error: Exception) {
            reject(invoke, "Failed to parse publish arguments", error)
            return
        }

        /** Seul le dossier SAF dépend du fournisseur de documents sélectionné. */
        fun publish(transfer: ExportTransfer?, signal: CancellationSignal?): JSObject {
            val source = localFile(args.sourcePath)
            require(source.isFile) { "Source file does not exist: ${args.sourcePath}" }

            return BufferedInputStream(FileInputStream(source), COPY_BUFFER_SIZE).use { input ->
                val name = resolveDisplayName(args.destinationUri, signal)
                writeFileToDownloads(name, input, args.folder, transfer, signal)
            }
        }
        if (args.folder?.startsWith("content://") == true) {
            runProvider(invoke, "Failed to publish file", 60_000, ::publish)
        } else {
            runInBackground(invoke, "Failed to publish file") { publish(null, null) }
        }
    }

    /** Lit le nom attribué après une éventuelle collision chez le fournisseur. */
    @Command
    fun exportDisplayName(invoke: Invoke) {
        runProvider(invoke, "Failed to read export name", 5_000) { _, signal ->
            val uri = invoke.parseArgs(OpenUriArgs::class.java).uri
            JSObject().apply { put("name", resolveDisplayName(uri, signal)) }
        }
    }

    /**
     * Ouvre une URI Android dans l'application associée à son type MIME.
     *
     * @param invoke Appel Tauri contenant l'URI et son type MIME.
     */
    @Command
    fun openUri(invoke: Invoke) {
        val args = try {
            invoke.parseArgs(OpenUriArgs::class.java)
        } catch (error: Exception) {
            reject(invoke, "Failed to parse URI arguments", error)
            return
        }

        hostActivity.runOnUiThread {
            try {
                val uri = shareableUri(args.uri)
                val intent = Intent(Intent.ACTION_VIEW).apply {
                    setDataAndType(uri, args.mimeType.ifBlank { "*/*" })
                    addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                }
                val opened = try {
                    hostActivity.startActivity(intent)
                    true
                } catch (_: ActivityNotFoundException) {
                    false
                }
                invoke.resolve(
                    JSObject().apply {
                        put("opened", opened)
                    }
                )
            } catch (error: Exception) {
                reject(invoke, "Failed to open URI", error)
            }
        }
    }

    /**
     * Ouvre la feuille de partage Android pour une URI ou un fichier local.
     *
     * @param invoke Appel Tauri contenant le fichier et son type MIME.
     */
    @Command
    fun shareUri(invoke: Invoke) {
        val args = try {
            invoke.parseArgs(OpenUriArgs::class.java)
        } catch (error: Exception) {
            reject(invoke, "Failed to parse share arguments", error)
            return
        }

        hostActivity.runOnUiThread {
            try {
                val sourceUri = Uri.parse(args.uri)
                // Le sélecteur demande une colonne "flags" absente de MediaStore.
                val filePath = if (sourceUri.scheme == "content" &&
                    sourceUri.authority == MediaStore.AUTHORITY) {
                    hostActivity.contentResolver.query(
                        sourceUri, arrayOf(MediaStore.MediaColumns.DATA), null, null, null
                    )?.use { cursor ->
                        if (cursor.moveToFirst()) cursor.getString(0)?.takeIf { it.isNotBlank() }
                        else null
                    }
                } else null
                val uri = shareableUri(filePath ?: args.uri)
                val intent = Intent(Intent.ACTION_SEND).apply {
                    type = args.mimeType.ifBlank { "*/*" }
                    putExtra(Intent.EXTRA_STREAM, uri)
                    // ClipData permet au sélecteur de lire le nom et l'aperçu du fichier.
                    clipData = ClipData.newUri(
                        hostActivity.contentResolver, resolveDisplayName(args.uri), uri
                    )
                    addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                }
                hostActivity.startActivity(Intent.createChooser(intent, null))
                invoke.resolve(JSObject().apply { put("opened", true) })
            } catch (error: Exception) {
                reject(invoke, "Failed to share URI", error)
            }
        }
    }

    /**
     * Importe une URI Android dans un dossier local sans charger son contenu en mémoire.
     *
     * Le nom affiché par le fournisseur est nettoyé et suffixé si un fichier homonyme existe.
     *
     * @param invoke Appel Tauri contenant l'URI source et le dossier local de destination.
     */
    @Command
    fun importUri(invoke: Invoke) {
        val args = try {
            invoke.parseArgs(ImportUriArgs::class.java)
        } catch (error: Exception) {
            reject(invoke, "Failed to parse import arguments", error)
            return
        }

        runInBackground(invoke, "Failed to import URI") {
            val destinationDirectory = File(args.destinationDir)
            require(
                destinationDirectory.isDirectory ||
                    (!destinationDirectory.exists() && destinationDirectory.mkdirs())
            ) {
                "Cannot create destination directory: ${args.destinationDir}"
            }

            val safeName = sanitizeFileName(resolveDisplayName(args.uri))
            val destination = createAvailableFile(destinationDirectory, safeName)
            try {
                openImportSource(args.uri).use { input ->
                    BufferedOutputStream(
                        FileOutputStream(destination),
                        COPY_BUFFER_SIZE
                    ).use { output ->
                        input.copyTo(output, COPY_BUFFER_SIZE)
                    }
                }
            } catch (error: Exception) {
                destination.delete()
                throw error
            }

            JSObject().apply {
                put("path", destination.absolutePath)
            }
        }
    }

    /** Ouvre le sélecteur système de destination. @param invoke Requête Tauri. */
    @Command
    fun pickExportFolder(invoke: Invoke) {
        hostActivity.runOnUiThread {
            val intent = Intent(Intent.ACTION_OPEN_DOCUMENT_TREE).apply {
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION or
                    Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION or Intent.FLAG_GRANT_PREFIX_URI_PERMISSION)
            }
            startActivityForResult(invoke, intent, "exportFolderResult")
        }
    }

    /** Conserve les droits de lecture et d’écriture du dossier choisi.
     * @param invoke Requête initiale. @param result Choix Android. */
    @ActivityCallback
    fun exportFolderResult(invoke: Invoke, result: ActivityResult) {
        val uri = result.data?.data
        if (result.resultCode != Activity.RESULT_OK || uri == null) {
            invoke.resolve(JSObject().apply { put("path", "") })
            return
        }
        try {
            hostActivity.contentResolver.takePersistableUriPermission(uri,
                Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION)
            invoke.resolve(JSObject().apply { put("path", uri.toString()) })
        } catch (error: SecurityException) {
            reject(invoke, "Folder access denied", error)
        }
    }

    /**
     * Ouvre le sélecteur Android de dossiers pour la pool d'arrière-plans.
     *
     * @param invoke Appel Tauri à résoudre avec le chemin de la pool importée.
     */
    @Command
    fun pickBackgroundFolder(invoke: Invoke) {
        hostActivity.runOnUiThread {
            try {
                val intent = Intent(Intent.ACTION_OPEN_DOCUMENT_TREE).apply {
                    addFlags(
                        Intent.FLAG_GRANT_READ_URI_PERMISSION or
                            Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION or
                            Intent.FLAG_GRANT_PREFIX_URI_PERMISSION
                    )
                }
                startActivityForResult(invoke, intent, "backgroundFolderPickerResult")
            } catch (error: Exception) {
                reject(invoke, "Failed to open background folder picker", error)
            }
        }
    }

    /**
     * Écrit un fichier texte dans le dossier public Download.
     *
     * @param invoke Appel Tauri contenant le nom et le contenu du fichier.
     */
    @Command
    fun saveTextFileToDownloads(invoke: Invoke) {
        if (!ensureDownloadsPermission(invoke)) return
        val args = try {
            invoke.parseArgs(SaveDownloadFileArgs::class.java)
        } catch (error: Exception) {
            reject(invoke, "Failed to parse download arguments", error)
            return
        }

        runInBackground(invoke, "Failed to save file to Downloads") {
            ByteArrayInputStream(args.content.toByteArray(Charsets.UTF_8)).use { input ->
                writeFileToDownloads(args.fileName, input, args.folder)
            }
        }
    }

    /**
     * Traite le dossier choisi par le sélecteur SAF et importe ses médias compatibles.
     *
     * @param invoke Appel Tauri en attente de la sélection.
     * @param result Résultat de l'activité Android.
     */
    @ActivityCallback
    fun backgroundFolderPickerResult(invoke: Invoke, result: ActivityResult) {
        try {
            when (result.resultCode) {
                Activity.RESULT_OK -> {
                    val uri = result.data?.data
                    if (uri == null) {
                        invoke.reject("Background folder picker returned no folder")
                        return
                    }

                    try {
                        hostActivity.contentResolver.takePersistableUriPermission(
                            uri,
                            Intent.FLAG_GRANT_READ_URI_PERMISSION
                        )
                    } catch (_: SecurityException) {
                        // Certains fournisseurs n'autorisent pas la persistance, mais l'accès courant suffit.
                    }
                    runInBackground(invoke, "Failed to import background folder") {
                        importBackgroundFolder(uri)
                    }
                }
                Activity.RESULT_CANCELED -> invoke.reject("Background folder picker cancelled")
                else -> invoke.reject("Failed to pick background folder")
            }
        } catch (error: Exception) {
            reject(invoke, "Failed to read background folder selection", error)
        }
    }

    /**
     * Empêche l'écran de s'éteindre pendant le rendu, sans acquérir de verrou système global.
     *
     * @param invoke Appel Tauri indiquant si le drapeau doit être actif.
     */
    @Command
    fun setKeepScreenOn(invoke: Invoke) {
        val args = try {
            invoke.parseArgs(KeepScreenOnArgs::class.java)
        } catch (error: Exception) {
            reject(invoke, "Failed to parse screen flag arguments", error)
            return
        }

        hostActivity.runOnUiThread {
            try {
                if (args.enabled) {
                    hostActivity.window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                } else {
                    hostActivity.window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                }
                invoke.resolve(
                    JSObject().apply {
                        put("enabled", args.enabled)
                    }
                )
            } catch (error: Exception) {
                reject(invoke, "Failed to update screen flag", error)
            }
        }
    }

    /**
     * Démarre le service Android au premier plan qui protège et affiche l'export.
     *
     * @param invoke Appel Tauri contenant l'identifiant et les textes localisés.
     */
    @Command
    fun startExportService(invoke: Invoke) {
        try {
            val args = invoke.parseArgs(StartExportServiceArgs::class.java)
            require(args.exportId.isNotBlank()) { "Export id cannot be empty" }
            val intent = Intent(hostActivity, ExportForegroundService::class.java).apply {
                action = ExportForegroundService.ACTION_START
                putExtra(ExportForegroundService.EXTRA_EXPORT_ID, args.exportId)
                putExtra(ExportForegroundService.EXTRA_FILE_NAME, args.fileName)
                putExtra(ExportForegroundService.EXTRA_STATE, args.state)
                putExtra(ExportForegroundService.EXTRA_PROGRESS, 0)
                putExtra(ExportForegroundService.EXTRA_STATE_LABELS, args.stateLabels)
                putExtra(ExportForegroundService.EXTRA_CAPTURING_HINT, args.capturingHint)
                putExtra(ExportForegroundService.EXTRA_BACKGROUND_HINT, args.backgroundHint)
                putExtra(ExportForegroundService.EXTRA_COMPLETION_HINT, args.completionHint)
                putExtra(ExportForegroundService.EXTRA_CANCEL_LABEL, args.cancelLabel)
                putExtra(ExportForegroundService.EXTRA_CANCELLING_LABEL, args.cancellingLabel)
                putExtra(ExportForegroundService.EXTRA_CHANNEL_NAME, args.channelName)
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                hostActivity.startForegroundService(intent)
            } else {
                hostActivity.startService(intent)
            }
            invoke.resolve(JSObject().apply { put("started", true) })
        } catch (error: Exception) {
            reject(invoke, "Failed to start export service", error)
        }
    }

    /**
     * Met à jour la notification et renvoie le marqueur d'annulation natif.
     *
     * @param invoke Appel Tauri contenant la phase et la progression.
     */
    @Command
    fun updateExportService(invoke: Invoke) {
        try {
            val args = invoke.parseArgs(UpdateExportServiceArgs::class.java)
            hostActivity.startService(
                Intent(hostActivity, ExportForegroundService::class.java).apply {
                    action = ExportForegroundService.ACTION_UPDATE
                    putExtra(ExportForegroundService.EXTRA_EXPORT_ID, args.exportId)
                    putExtra(ExportForegroundService.EXTRA_STATE, args.state)
                    putExtra(ExportForegroundService.EXTRA_PROGRESS, args.progress)
                }
            )
            invoke.resolve(
                JSObject().apply {
                    put(
                        "cancelled",
                        ExportForegroundService.isCancellationRequested(hostActivity, args.exportId)
                    )
                }
            )
        } catch (error: Exception) {
            reject(invoke, "Failed to update export service", error)
        }
    }

    /**
     * Bascule la notification vers le message autorisant l'arrière-plan.
     *
     * @param invoke Appel Tauri contenant l'identifiant d'export.
     */
    @Command
    fun markExportBackgroundReady(invoke: Invoke) {
        try {
            val args = invoke.parseArgs(ExportServiceArgs::class.java)
            hostActivity.startService(
                Intent(hostActivity, ExportForegroundService::class.java).apply {
                    action = ExportForegroundService.ACTION_BACKGROUND_READY
                    putExtra(ExportForegroundService.EXTRA_EXPORT_ID, args.exportId)
                }
            )
            invoke.resolve(JSObject().apply { put("ready", true) })
        } catch (error: Exception) {
            reject(invoke, "Failed to update export background state", error)
        }
    }

    /**
     * Arrête le service et retire sa notification.
     *
     * @param invoke Appel Tauri contenant l'identifiant d'export.
     */
    @Command
    fun stopExportService(invoke: Invoke) {
        try {
            invoke.parseArgs(ExportServiceArgs::class.java)
            val stopped = hostActivity.stopService(
                Intent(hostActivity, ExportForegroundService::class.java)
            )
            invoke.resolve(JSObject().apply { put("stopped", stopped) })
        } catch (error: Exception) {
            reject(invoke, "Failed to stop export service", error)
        }
    }

    /**
     * Lit le marqueur posé par l'action Annuler de la notification.
     *
     * @param invoke Appel Tauri contenant l'identifiant d'export.
     */
    @Command
    fun isExportCancellationRequested(invoke: Invoke) {
        try {
            val args = invoke.parseArgs(ExportServiceArgs::class.java)
            invoke.resolve(
                JSObject().apply {
                    put(
                        "cancelled",
                        ExportForegroundService.isCancellationRequested(hostActivity, args.exportId)
                    )
                }
            )
        } catch (error: Exception) {
            reject(invoke, "Failed to read export cancellation state", error)
        }
    }

    /**
     * Rechiffre les comptes V3 dans le coffre V4 sans modifier les préférences historiques.
     * @param invoke Appel Tauri recevant uniquement le bilan du transfert.
     */
    @Command
    fun migrateAccounts(invoke: Invoke) {
        val previous = hostActivity.getSharedPreferences("qurancaption_secure_auth", Activity.MODE_PRIVATE)
        var success = true
        for (key in listOf(SESSION_KEY, HF_CLOUD_TOKEN_KEY)) {
            val name = secureStorageKey(key)
            try {
                if (securePreferences.contains(name)) continue
                val encrypted = previous.getString(name, null) ?: continue
                val store = KeyStore.getInstance(ANDROID_KEYSTORE).apply { load(null) }
                val oldKey = store.getKey("qurancaption_quran_auth", null) as SecretKey
                val value = encryptSecureValue(decryptSecureValue(encrypted, oldKey))
                check(securePreferences.edit().putString(name, value).commit())
            } catch (_: Exception) {
                success = false
            }
        }
        invoke.resolve(JSObject().apply { put("success", success) })
    }

    /**
     * Chiffre puis stocke une valeur OAuth avec une clé AES non exportable de l'Android Keystore.
     *
     * @param invoke Appel Tauri contenant la clé autorisée et sa valeur.
     */
    @Command
    fun secureSet(invoke: Invoke) {
        try {
            val args = invoke.parseArgs(SecureValueArgs::class.java)
            val storageKey = secureStorageKey(args.key)
            val encryptedValue = encryptSecureValue(args.value)
            check(securePreferences.edit().putString(storageKey, encryptedValue).commit()) {
                "Encrypted preferences write failed"
            }
            invoke.resolve(JSObject().apply { put("success", true) })
        } catch (error: Exception) {
            reject(invoke, "Failed to store OAuth data securely", error)
        }
    }

    /**
     * Lit et déchiffre une valeur OAuth depuis le stockage privé de l'application.
     *
     * @param invoke Appel Tauri contenant la clé autorisée.
     */
    @Command
    fun secureGet(invoke: Invoke) {
        try {
            val args = invoke.parseArgs(SecureKeyArgs::class.java)
            val storageKey = secureStorageKey(args.key)
            val encryptedValue = securePreferences.getString(storageKey, null)
            val value = encryptedValue?.let {
                try {
                    decryptSecureValue(it)
                } catch (_: Exception) {
                    // Une sauvegarde restaurée ne possède plus la clé Keystore d'origine.
                    securePreferences.edit().remove(storageKey).commit()
                    null
                }
            }
            invoke.resolve(JSObject().apply { put("value", value ?: JSONObject.NULL) })
        } catch (error: Exception) {
            reject(invoke, "Failed to read OAuth data securely", error)
        }
    }

    /**
     * Supprime une valeur OAuth du stockage chiffré.
     *
     * @param invoke Appel Tauri contenant la clé autorisée.
     */
    @Command
    fun secureDelete(invoke: Invoke) {
        try {
            val args = invoke.parseArgs(SecureKeyArgs::class.java)
            check(securePreferences.edit().remove(secureStorageKey(args.key)).commit()) {
                "Encrypted preferences delete failed"
            }
            invoke.resolve(JSObject().apply { put("success", true) })
        } catch (error: Exception) {
            reject(invoke, "Failed to delete OAuth data securely", error)
        }
    }

    /**
     * Valide une clé OAuth avant de construire sa clé SharedPreferences.
     *
     * @param key Clé logique demandée par le frontend.
     * @return Clé de stockage privée et préfixée.
     */
    private fun secureStorageKey(key: String): String {
        require(key == SESSION_KEY || key == PENDING_VERIFIER_KEY || key == "quran_auth_pending_window" || key == HF_CLOUD_TOKEN_KEY) {
            "Unsupported secure storage key"
        }
        return "$SECURE_VALUE_PREFIX$key"
    }

    /**
     * Retourne la clé AES Android existante ou en génère une non exportable.
     *
     * @return Clé AES protégée par l'Android Keystore.
     */
    private fun getOrCreateSecureKey(): SecretKey {
        val keyStore = KeyStore.getInstance(ANDROID_KEYSTORE).apply { load(null) }
        (keyStore.getKey(KEYSTORE_ALIAS, null) as? SecretKey)?.let { return it }

        return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, ANDROID_KEYSTORE).run {
            init(
                KeyGenParameterSpec.Builder(
                    KEYSTORE_ALIAS,
                    KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT
                )
                    .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                    .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                    .build()
            )
            generateKey()
        }
    }

    /**
     * Chiffre une valeur UTF-8 en AES-GCM et sérialise l'IV avec le texte chiffré.
     *
     * @param value Valeur OAuth en clair.
     * @return Charge utile Base64 prête à persister.
     */
    private fun encryptSecureValue(value: String): String {
        val cipher = Cipher.getInstance(AES_GCM_TRANSFORMATION)
        cipher.init(Cipher.ENCRYPT_MODE, getOrCreateSecureKey())
        val encrypted = cipher.doFinal(value.toByteArray(Charsets.UTF_8))
        val encodedIv = Base64.encodeToString(cipher.iv, Base64.NO_WRAP)
        val encodedValue = Base64.encodeToString(encrypted, Base64.NO_WRAP)
        return "$encodedIv.$encodedValue"
    }

    /**
     * Déchiffre une charge utile AES-GCM produite par [encryptSecureValue].
     *
     * @param value IV et texte chiffré encodés en Base64.
     * @param key Clé du coffre ayant enregistré la valeur.
     * @return Valeur OAuth UTF-8 déchiffrée.
     */
    private fun decryptSecureValue(value: String, key: SecretKey = getOrCreateSecureKey()): String {
        val parts = value.split('.', limit = 2)
        require(parts.size == 2) { "Invalid encrypted OAuth value" }
        val iv = Base64.decode(parts[0], Base64.NO_WRAP)
        val encrypted = Base64.decode(parts[1], Base64.NO_WRAP)
        val cipher = Cipher.getInstance(AES_GCM_TRANSFORMATION)
        cipher.init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(128, iv))
        return String(cipher.doFinal(encrypted), Charsets.UTF_8)
    }

    /** Débloque Tauri avant de demander l'arrêt au fournisseur, qui peut lui-même rester bloqué. */
    private fun runProvider(
        invoke: Invoke,
        context: String,
        idleMs: Long,
        operation: (ExportTransfer, CancellationSignal) -> JSObject
    ) {
        val transfer = ExportTransfer(idleMs)
        val signal = CancellationSignal()
        val worker = thread(name = "QuranCaption-Provider") {
            try {
                val result = operation(transfer, signal)
                if (transfer.finish()) invoke.resolve(result) else transfer.discard()
            } catch (error: Exception) {
                if (transfer.finish()) reject(invoke, context, error)
                transfer.discard()
            }
        }
        thread(name = "QuranCaption-ProviderTimeout") {
            if (transfer.timedOut()) {
                invoke.reject("$context: Android export provider timeout")
                worker.interrupt()
                // La fermeture du descripteur peut elle-même attendre le fournisseur.
                thread(name = "QuranCaption-ProviderCleanup") { transfer.discard() }
                runCatching { signal.cancel() }
            }
        }
    }

    /**
     * Exécute une opération de fichiers hors du thread principal Android.
     *
     * @param invoke Appel Tauri à résoudre ou rejeter.
     * @param context Contexte utilisé si l'opération échoue.
     * @param operation Opération native produisant la réponse JSON.
     */
    private fun runInBackground(
        invoke: Invoke,
        context: String,
        operation: () -> JSObject
    ) {
        Thread(
            {
                try {
                    invoke.resolve(operation())
                } catch (error: Exception) {
                    reject(invoke, context, error)
                }
            },
            "QuranCaption-AndroidMedia"
        ).start()
    }

    /**
     * Convertit un chemin local brut ou une URI `file://` en fichier.
     *
     * @param value Chemin ou URI locale.
     * @return Fichier local correspondant.
     */
    private fun localFile(value: String): File {
        val uri = Uri.parse(value)
        return if (uri.scheme.equals("file", ignoreCase = true)) {
            File(requireNotNull(uri.path) { "File URI has no path: $value" })
        } else {
            File(value)
        }
    }

    /**
     * Convertit un chemin local en URI partageable ou conserve une URI de contenu existante.
     *
     * @param value URI ou chemin local.
     * @return URI lisible par une application Android externe.
     */
    private fun shareableUri(value: String): Uri {
        if (value.startsWith("content://")) return Uri.parse(value)
        return FileProvider.getUriForFile(
            hostActivity,
            "${hostActivity.packageName}.fileprovider",
            localFile(value),
        )
    }

    /**
     * Demande l'accès à Download sur Android 7 à 9 lorsque nécessaire.
     * @param invoke Appel à reprendre après autorisation.
     * @return `true` si la publication peut démarrer.
     */
    private fun ensureDownloadsPermission(invoke: Invoke): Boolean {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q ||
            getPermissionState("downloads") == PermissionState.GRANTED) return true

        hostActivity.runOnUiThread {
            requestPermissionForAlias("downloads", invoke, "downloadsPermissionResult")
        }
        return false
    }

    /**
     * Reprend la publication après l'autorisation de stockage Android.
     * @param invoke Appel de publication en attente.
     */
    @PermissionCallback
    fun downloadsPermissionResult(invoke: Invoke) {
        if (getPermissionState("downloads") != PermissionState.GRANTED) {
            invoke.reject("Downloads storage permission denied")
            return
        }
        when (invoke.command) {
            "checkExportDestination" -> checkExportDestination(invoke)
            "publishFile" -> publishFile(invoke)
            "saveTextFileToDownloads" -> saveTextFileToDownloads(invoke)
        }
    }

    /**
     * Copie un flux dans Download et publie son type MIME pour les autres applications.
     * @param fileName Nom proposé pour le fichier.
     * @param input Flux source, fermé par l'appelant.
     * @param folderName Sous-dossier Download ou arbre SAF.
     * @param transfer Suivi des écritures de la vidéo.
     * @param signal Annulation de l'ouverture du document.
     * @return Réponse contenant l'URI publique ou le chemin créé.
     */
    private fun writeFileToDownloads(
        fileName: String, input: InputStream, folderName: String?,
        transfer: ExportTransfer? = null, signal: CancellationSignal? = null
    ): JSObject {
        val extension = File(fileName).extension.lowercase(Locale.ROOT).take(16)
        val ending = if (extension.isEmpty()) "" else ".${sanitizeFileName(extension)}"
        val safeName = sanitizeFileName(File(fileName).nameWithoutExtension)
            .take(MAX_FILENAME_LENGTH - ending.length) + ending
        val mimeType = when (extension) {
            "json" -> "application/json"
            "qc" -> "application/octet-stream"
            "srt" -> "application/x-subrip"
            "vtt" -> "text/vtt"
            "txt" -> "text/plain"
            "mp4" -> "video/mp4"
            "webm" -> "video/webm"
            "mov" -> "video/quicktime"
            else -> MimeTypeMap.getSingleton().getMimeTypeFromExtension(extension)
                ?: "application/octet-stream"
        }

        if (folderName?.startsWith("content://") == true) {
            val tree = Uri.parse(folderName)
            val resolver = hostActivity.contentResolver
            val parent = DocumentsContract.buildDocumentUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree))
            transfer?.progress()
            val created = DocumentsContract.createDocument(resolver, parent, mimeType, safeName)
                ?: error("Unable to create document in selected folder")
            try {
                if (transfer == null) {
                    val stream = resolver.openOutputStream(created, "w") ?: error("Unable to write document")
                    stream.use { input.copyTo(it, COPY_BUFFER_SIZE) }
                } else {
                    transfer.created { DocumentsContract.deleteDocument(resolver, created) }
                    val descriptor = resolver.openAssetFileDescriptor(created, "w", signal)
                        ?: error("Unable to write document")
                    descriptor.use { file ->
                        signal?.setOnCancelListener { runCatching { file.close() } }
                        file.createOutputStream().use { transfer.copy(input, it, COPY_BUFFER_SIZE) }
                    }
                }
            } catch (error: Exception) {
                if (transfer == null) runCatching { DocumentsContract.deleteDocument(resolver, created) }
                throw error
            }
            return JSObject().apply { put("uri", created.toString()) }
        }
        val subfolder = folderName.orEmpty()
        require(subfolder != "." && subfolder != ".." && subfolder.none { it in "<>:\"/\\|?*" || it.isISOControl() })
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
            val downloads = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS)
            val folder = File(downloads, subfolder)
            require(subfolder.isEmpty() || folder.canonicalFile.parentFile == downloads.canonicalFile)
            require(folder.isDirectory || folder.mkdirs()) { "Unable to create public Downloads" }
            val destination = createAvailableFile(folder, safeName)
            try {
                BufferedOutputStream(FileOutputStream(destination), COPY_BUFFER_SIZE).use { output ->
                    input.copyTo(output, COPY_BUFFER_SIZE)
                }
            } catch (error: Exception) {
                destination.delete()
                throw error
            }
            MediaScannerConnection.scanFile(
                hostActivity, arrayOf(destination.absolutePath), arrayOf(mimeType), null
            )
            return JSObject().apply { put("uri", destination.absolutePath) }
        }

        val values = ContentValues().apply {
            put(MediaStore.MediaColumns.DISPLAY_NAME, safeName)
            put(MediaStore.MediaColumns.MIME_TYPE, mimeType)
            put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/" + subfolder)
            put(MediaStore.MediaColumns.IS_PENDING, 1)
        }
        val resolver = hostActivity.contentResolver
        val uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
            ?: error("Unable to create file in public Downloads")
        try {
            val stream = resolver.openOutputStream(uri, "w")
                ?: error("Unable to open file in public Downloads")
            BufferedOutputStream(stream, COPY_BUFFER_SIZE).use { output ->
                input.copyTo(output, COPY_BUFFER_SIZE)
            }
            check(resolver.update(uri, ContentValues().apply {
                put(MediaStore.MediaColumns.IS_PENDING, 0)
            }, null, null) == 1) { "Unable to publish file in public Downloads" }
        } catch (error: Exception) {
            resolver.delete(uri, null, null)
            throw error
        }
        return JSObject().apply { put("uri", uri.toString()) }
    }

    /**
     * Ouvre une URI Android ou un chemin local en lecture bufferisée.
     *
     * @param value URI ou chemin local à importer.
     * @return Flux de lecture bufferisé.
     */
    private fun openImportSource(value: String): InputStream {
        val uri = Uri.parse(value)
        val stream = if (uri.scheme == null || uri.scheme.equals("file", ignoreCase = true)) {
            FileInputStream(localFile(value))
        } else {
            hostActivity.contentResolver.openInputStream(uri)
                ?: error("Cannot open source URI: $value")
        }
        return BufferedInputStream(stream, COPY_BUFFER_SIZE)
    }

    /**
     * Copie les fichiers multimédias directs d'un dossier SAF dans le stockage privé de l'app.
     *
     * @param treeUri URI SAF du dossier sélectionné.
     * @return Réponse contenant le dossier local utilisable par l'export.
     */
    private fun importBackgroundFolder(treeUri: Uri): JSObject {
        val treeDocumentId = DocumentsContract.getTreeDocumentId(treeUri)
        val childrenUri = DocumentsContract.buildChildDocumentsUriUsingTree(
            treeUri,
            treeDocumentId
        )
        val projection = arrayOf(
            DocumentsContract.Document.COLUMN_DOCUMENT_ID,
            DocumentsContract.Document.COLUMN_DISPLAY_NAME,
            DocumentsContract.Document.COLUMN_MIME_TYPE
        )
        val mediaEntries = mutableListOf<Pair<String, String>>()
        val cursor = hostActivity.contentResolver.query(
            childrenUri,
            projection,
            null,
            null,
            null
        ) ?: error("Cannot read selected background folder")

        cursor.use {
            val documentIdIndex = it.getColumnIndexOrThrow(
                DocumentsContract.Document.COLUMN_DOCUMENT_ID
            )
            val displayNameIndex = it.getColumnIndexOrThrow(
                DocumentsContract.Document.COLUMN_DISPLAY_NAME
            )
            val mimeTypeIndex = it.getColumnIndexOrThrow(
                DocumentsContract.Document.COLUMN_MIME_TYPE
            )
            while (it.moveToNext()) {
                val documentId = it.getString(documentIdIndex).orEmpty()
                val displayName = it.getString(displayNameIndex).orEmpty()
                val mimeType = it.getString(mimeTypeIndex).orEmpty()
                if (
                    documentId.isNotBlank() &&
                    mimeType != DocumentsContract.Document.MIME_TYPE_DIR &&
                    isSupportedBackgroundFile(displayName)
                ) {
                    mediaEntries += documentId to displayName
                }
            }
        }

        require(mediaEntries.isNotEmpty()) {
            "Selected folder contains no supported background media"
        }

        val destinationDirectory = File(
            hostActivity.applicationInfo.dataDir,
            RANDOM_BACKGROUND_POOL_DIRECTORY
        )
        resetDirectory(destinationDirectory)
        var copiedCount = 0
        for ((documentId, displayName) in mediaEntries) {
            val sourceUri = DocumentsContract.buildDocumentUriUsingTree(treeUri, documentId)
            val destination = createAvailableFile(
                destinationDirectory,
                sanitizeFileName(displayName)
            )
            try {
                openImportSource(sourceUri.toString()).use { input ->
                    BufferedOutputStream(
                        FileOutputStream(destination),
                        COPY_BUFFER_SIZE
                    ).use { output ->
                        input.copyTo(output, COPY_BUFFER_SIZE)
                    }
                }
                copiedCount += 1
            } catch (_: Exception) {
                destination.delete()
            }
        }

        require(copiedCount > 0) {
            "Unable to import media from selected background folder"
        }
        return JSObject().apply {
            put("path", destinationDirectory.absolutePath)
        }
    }

    /**
     * Vérifie l'extension d'un fichier de fond pris en charge par l'export.
     *
     * @param fileName Nom fourni par le fournisseur Android.
     * @return `true` si le fichier peut être ajouté à la pool.
     */
    private fun isSupportedBackgroundFile(fileName: String): Boolean {
        val extension = fileName.substringAfterLast('.', "").lowercase()
        return extension in RANDOM_BACKGROUND_EXTENSIONS
    }

    /**
     * Vide ou crée le dossier local de la pool sans supprimer le dossier lui-même.
     *
     * @param directory Dossier de destination.
     */
    private fun resetDirectory(directory: File) {
        require(directory.isDirectory || (!directory.exists() && directory.mkdirs())) {
            "Cannot create background pool directory: ${directory.absolutePath}"
        }
        directory.listFiles()?.forEach { entry ->
            require(entry.deleteRecursively()) {
                "Cannot clear background pool entry: ${entry.absolutePath}"
            }
        }
    }

    /**
     * Lit le nom affiché par le fournisseur de documents Android.
     *
     * @param value URI ou chemin local source.
     * @param signal Annulation de la requête si le fournisseur ne répond plus.
     * @return Nom proposé pour le fichier importé.
     */
    private fun resolveDisplayName(value: String, signal: CancellationSignal? = null): String {
        val uri = Uri.parse(value)
        if (uri.scheme.equals("content", ignoreCase = true)) {
            hostActivity.contentResolver.query(
                uri,
                arrayOf(OpenableColumns.DISPLAY_NAME),
                null,
                null,
                null,
                signal
            )?.use { cursor ->
                val nameIndex = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                if (nameIndex >= 0 && cursor.moveToFirst()) {
                    cursor.getString(nameIndex)?.takeIf { it.isNotBlank() }?.let { return it }
                }
            }
        }

        return if (uri.scheme == null || uri.scheme.equals("file", ignoreCase = true)) {
            localFile(value).name
        } else {
            uri.lastPathSegment.orEmpty()
        }.ifBlank { DEFAULT_IMPORTED_FILE_NAME }
    }

    /**
     * Retire les séparateurs et caractères dangereux d'un nom fourni par une URI.
     *
     * @param displayName Nom affiché par le fournisseur Android.
     * @return Nom sûr limité à une longueur raisonnable.
     */
    private fun sanitizeFileName(displayName: String): String {
        val leafName = displayName.substringAfterLast('/').substringAfterLast('\\')
        return leafName
            .map { character ->
                if (character.code < 32 || character in INVALID_FILENAME_CHARACTERS) {
                    '_'
                } else {
                    character
                }
            }
            .joinToString("")
            .trim()
            .trim('.')
            .take(MAX_FILENAME_LENGTH)
            .ifBlank { DEFAULT_IMPORTED_FILE_NAME }
    }

    /**
     * Réserve un fichier disponible en ajoutant un suffixe numérique si nécessaire.
     *
     * @param directory Dossier local de destination.
     * @param fileName Nom de fichier déjà sécurisé.
     * @return Nouveau fichier réservé sans écraser de contenu existant.
     */
    private fun createAvailableFile(directory: File, fileName: String): File {
        val extensionSeparator = fileName.lastIndexOf('.').takeIf { it > 0 }
        val baseName = extensionSeparator?.let { fileName.substring(0, it) } ?: fileName
        val extension = extensionSeparator?.let { fileName.substring(it) }.orEmpty()
        var suffix = 0

        while (true) {
            val candidateName = if (suffix == 0) {
                fileName
            } else {
                "$baseName ($suffix)$extension"
            }
            val candidate = File(directory, candidateName)
            if (candidate.createNewFile()) {
                return candidate
            }
            suffix += 1
        }
    }

    /**
     * Journalise puis rejette proprement un appel natif en échec.
     *
     * @param invoke Appel Tauri à rejeter.
     * @param context Contexte court de l'opération.
     * @param error Erreur native rencontrée.
     */
    private fun reject(invoke: Invoke, context: String, error: Exception) {
        val message = "$context: ${error.message ?: error.javaClass.simpleName}"
        Logger.error(message)
        invoke.reject(message)
    }

    companion object {
        private const val ANDROID_KEYSTORE = "AndroidKeyStore"
        private const val AES_GCM_TRANSFORMATION = "AES/GCM/NoPadding"
        private const val KEYSTORE_ALIAS = "qurancaption_quran_auth_v4"
        private const val SECURE_PREFERENCES_NAME = "qurancaption_secure_auth_v4"
        private const val SECURE_VALUE_PREFIX = "oauth."
        private const val SESSION_KEY = "quran_auth_session"
        private const val PENDING_VERIFIER_KEY = "quran_auth_pending_verifier"
        private const val HF_CLOUD_TOKEN_KEY = "hugging_face_cloud_token"
        private const val COPY_BUFFER_SIZE = 64 * 1024
        private const val MAX_FILENAME_LENGTH = 180
        private const val DEFAULT_IMPORTED_FILE_NAME = "imported_file"
        private const val RANDOM_BACKGROUND_POOL_DIRECTORY = "random-background-pool"
        private val RANDOM_BACKGROUND_EXTENSIONS = setOf(
            "png",
            "jpg",
            "jpeg",
            "gif",
            "bmp",
            "webp",
            "mp4",
            "avi",
            "mov",
            "mkv",
            "flv",
            "webm"
        )
        private val INVALID_FILENAME_CHARACTERS = setOf('/', '\\', ':', '*', '?', '"', '<', '>', '|')
    }
}
