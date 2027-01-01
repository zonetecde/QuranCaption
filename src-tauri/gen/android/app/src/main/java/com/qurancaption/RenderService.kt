package com.qurancaption

import android.app.Service
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.ServiceConnection
import android.os.Binder
import android.os.Build
import android.os.IBinder
import android.os.Parcel
import android.os.ParcelFileDescriptor
import android.os.Process
import android.view.Surface
import androidx.annotation.Keep
import com.arthenica.ffmpegkit.FFmpegKit
import com.arthenica.ffmpegkit.FFmpegSession
import com.arthenica.ffmpegkit.FFprobeKit
import com.arthenica.ffmpegkit.SessionState
import java.util.concurrent.CompletableFuture
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.TimeoutException
import org.json.JSONArray
import org.json.JSONObject

private const val CONNECT = IBinder.FIRST_CALL_TRANSACTION
private const val SURFACE = CONNECT + 1

/** Un seul moteur à la fois. Après une coupure, la reprise utilise un processus distinct. */
internal fun nextRenderService(current: Class<out RenderService>, failed: Boolean) = when {
    current == PreviewService::class.java -> current
    failed && current == ExportService::class.java -> ExportRecoveryService::class.java
    else -> ExportService::class.java
}

/** Une liaison par moteur. Binder transporte les descripteurs, les réglages et la Surface. */
internal class RenderLink(private var type: Class<out RenderService>) {
    companion object {
        private val watchdog = Executors.newSingleThreadScheduledExecutor()
        val preview = RenderLink(PreviewService::class.java)
        val export = RenderLink(ExportService::class.java)
    }

    @Volatile private var binding: ServiceConnection? = null
    @Volatile private var connected: IBinder? = null
    private var retiring: IBinder? = null
    private var target: Surface? = null
    private var pid = 0
    private var started = 0L
    private var processName = ""

    /** Distingue un crash natif d'un arrêt imposé par Android ou d'une ancienne instance. */
    fun exitReason(context: Context): Int {
        if (Build.VERSION.SDK_INT < 30 || pid == 0) return 0
        val manager = context.getSystemService(android.app.ActivityManager::class.java)
        // Le canal peut se fermer juste avant l'enregistrement de la cause par Android.
        repeat(8) {
            val exit = runCatching { manager.getHistoricalProcessExitReasons(context.packageName, pid, 1) }
                .getOrNull()?.firstOrNull()
            if (exit != null && exit.processName == processName && exit.timestamp >= started) {
                if (exit.reason == android.app.ApplicationExitInfo.REASON_CRASH_NATIVE &&
                    exit.status !in setOf(0, 6, 7, 11)) return 0
                return exit.reason
            }
            Thread.sleep(60)
        }
        return 0
    }

    /** Empêche Android de redémarrer un moteur dont le canal va être fermé au repos. */
    fun release(context: Context, stalled: Boolean = false, failed: Boolean = false) {
        val connection = binding
        binding = null
        val binder = connected
        connected = null
        if (connection != null || failed) type = nextRenderService(type, failed)
        connection?.let {
            try {
                context.unbindService(it)
            } catch (_: IllegalArgumentException) {
                // Certaines versions ne conservent aucune liaison après un refus.
            }
        }
        if (binder != null) retiring = binder
        if (stalled && pid > 0 && binder?.isBinderAlive == true) Process.killProcess(pid)
    }

    /** Redemande explicitement le service, même quand MIUI bloque le redémarrage automatique. */
    fun connect(activity: MainActivity, commands: Int, host: Int, presets: Int): Int {
        val context = activity.applicationContext
        release(context)
        // Une nouvelle liaison trop rapide pourrait reprendre le service en train de quitter nativeRun.
        retiring?.let { old ->
            for (attempt in 0 until 100) {
                if (!old.isBinderAlive) break
                Thread.sleep(10)
            }
        }
        retiring = null
        val pending = CompletableFuture<IBinder>()
        val ready = CompletableFuture<Int>()
        val connection = object : ServiceConnection {
            /** Réveille le thread de commande sans bloquer le fil principal. */
            override fun onServiceConnected(name: ComponentName, binder: IBinder) {
                pending.complete(binder)
            }

            /** Évite un nouvel envoi de surface à un processus disparu. */
            override fun onServiceDisconnected(name: ComponentName) {
                pending.cancel(false)
                ready.cancel(false)
                if (binding === this && connected?.isBinderAlive == false) connected = null
            }

            /** Une liaison morte ne recevra plus de confirmation. */
            override fun onBindingDied(name: ComponentName) = onServiceDisconnected(name)

            /** Évite de patienter trente secondes quand Android refuse la liaison. */
            override fun onNullBinding(name: ComponentName) = onServiceDisconnected(name)
        }
        started = System.currentTimeMillis()
        val data = Parcel.obtain()
        var bound = false
        try {
            val flags = if (this === export) Context.BIND_AUTO_CREATE or Context.BIND_IMPORTANT
                else Context.BIND_AUTO_CREATE
            bound = context.bindService(Intent(context, type), connection, flags)
            binding = connection
            check(bound)
            val binder = pending.get(30, TimeUnit.SECONDS)
            ParcelFileDescriptor.fromFd(commands).use { first ->
                ParcelFileDescriptor.fromFd(host).use { second ->
                    data.writeFileDescriptor(first.fileDescriptor)
                    data.writeFileDescriptor(second.fileDescriptor)
                    (if (presets < 0) null else ParcelFileDescriptor.fromFd(presets)).use { third ->
                        if (third != null) data.writeFileDescriptor(third.fileDescriptor)
                        data.writeString(activity.renderSettings())
                        // Une transaction synchrone resterait bloquée si le processus se fige après la liaison.
                        data.writeStrongBinder(object : Binder() {
                            /** Seul le service privé peut confirmer sa connexion à cette demande. */
                            override fun onTransact(code: Int, data: Parcel, reply: Parcel?, flags: Int): Boolean {
                                if (code != CONNECT || getCallingUid() != Process.myUid()) return false
                                ready.complete(data.readInt())
                                return true
                            }
                        })
                        check(binder.transact(CONNECT, data, null, IBinder.FLAG_ONEWAY))
                    }
                }
            }
            pid = ready.get(10, TimeUnit.SECONDS)
            processName = context.packageName + when (type) {
                PreviewService::class.java -> ":preview"
                ExportRecoveryService::class.java -> ":export_recovery"
                else -> ":export"
            }
            connected = binder
            if (this === preview) activity.runOnUiThread {
                if (binding === connection && binder.isBinderAlive) target?.let { surface(it) }
            }
            return 0
        } catch (error: Exception) {
            release(context, failed = true)
            // Codes fermés partagés avec service.rs, sans texte d'exception ni chemin utilisateur.
            return when {
                error is SecurityException -> 3
                error is TimeoutException -> 2
                !bound -> 1
                else -> 4
            }
        } finally {
            data.recycle()
        }
    }

    /** Libère la cible avant le retour de surfaceDestroyed même après une rotation. */
    fun surface(value: Surface?) {
        target = value
        val binder = connected ?: return
        val servicePid = pid
        // Le pilote peut figer tout le service. Le délai doit être mesuré dans l'éditeur.
        val timeout = watchdog.schedule({
            if (connected === binder && binder.isBinderAlive && servicePid > 0) Process.killProcess(servicePid)
        }, 3500, TimeUnit.MILLISECONDS)
        val data = Parcel.obtain()
        val reply = Parcel.obtain()
        try {
            data.writeInt(if (value == null) 0 else 1)
            value?.writeToParcel(data, 0)
            binder.transact(SURFACE, data, reply, 0)
        } catch (_: android.os.RemoteException) {
            // Le canal de commandes signale la mort du service à l'éditeur.
            connected = null
        } finally {
            timeout.cancel(false)
            reply.recycle()
            data.recycle()
        }
    }
}

class PreviewService : RenderService()
open class ExportService : RenderService()
class ExportRecoveryService : ExportService()

@Keep
abstract class RenderService : Service(), AudioBridge {

    /** Démarre uniquement le moteur natif, sans seconde WebView ni instance de Tauri. */
    override fun onCreate() {
        super.onCreate()
        if (Build.VERSION.SDK_INT >= 30) {
            JavaCrash.install(getSystemService(android.app.ActivityManager::class.java))
        }
        System.loadLibrary("qurancaption_lib")
        NativeAudioPlayer.initialize(this)
    }

    private lateinit var settings: JSONObject
    @Volatile private var crashAdapter: JSONObject? = null

    /** Paramètres figés fournis par l'éditeur à la connexion, sans préférences multiprocessus. */
    @Keep
    fun renderSettings(): String = settings.toString()

    /** Échantillonné côté Rust, y compris si le lecteur est seul dans son processus. */
    @Keep
    fun nativeMemoryPressure(): Int = AndroidResources.pressure(this)

    /** Réutilise les informations renvoyées par le moteur, sans ouvrir de deuxième pilote. */
    @Keep
    fun nativeAdapter(name: String, driver: String, backend: String) {
        AndroidResources.record(this, name, driver, backend)
        if (backend == "Vulkan" || backend == "Gl") {
            crashAdapter = JSONObject()
                .put("android_gpu", name.filterNot(Char::isISOControl).trim().take(160).ifBlank { null })
                .put("android_driver", driver.filterNot(Char::isISOControl).trim().take(160).ifBlank { null })
                .put("backend", backend)
        }
    }

    /** Reçoit du thread de diagnostic Rust les rendus actifs de ce processus. */
    @Keep
    fun nativeRenderDiagnostics(renders: String) {
        if (!::settings.isInitialized) return
        val component = if (this is ExportService) "export" else "preview"
        CrashContext.record(this, component, renders, settings.optBoolean("crashShareResources"), crashAdapter)
    }

    /** Reçoit les commandes jusqu'à la fermeture du canal par l'éditeur. */
    private external fun nativeRun(commands: Int, host: Int, presets: Int)

    /** Prend sa propre référence ANativeWindow pendant la vie du holder. */
    private external fun nativeSurface(surface: Surface?)

    /** Limite la liaison au même UID et ferme les copies locales après transfert. */
    override fun onBind(intent: Intent): IBinder = object : Binder() {
        /** Les projets volumineux passent par les sockets pour éviter la limite de Binder. */
        override fun onTransact(code: Int, data: Parcel, reply: Parcel?, flags: Int): Boolean {
            if (getCallingUid() != Process.myUid()) return false
            when (code) {
                CONNECT -> {
                    val commands = data.readFileDescriptor()
                    val host = data.readFileDescriptor()
                    val presets = if (this@RenderService is ExportService) null else data.readFileDescriptor()
                    this@RenderService.settings = JSONObject(data.readString()!!)
                    kotlin.concurrent.thread(name = "qc-render") {
                        nativeRun(commands.detachFd(), host.detachFd(), presets?.detachFd() ?: -1)
                        // Le propriétaire du canal a disparu, y compris si Android garde le service en cache.
                        kotlin.system.exitProcess(0)
                    }
                    val ack = Parcel.obtain()
                    try {
                        ack.writeInt(Process.myPid())
                        data.readStrongBinder()?.transact(CONNECT, ack, null, IBinder.FLAG_ONEWAY)
                    } catch (_: android.os.RemoteException) {
                        // L'éditeur a disparu. Le canal fermé arrêtera le moteur.
                    } finally {
                        ack.recycle()
                    }
                }
                SURFACE -> {
                    val surface = if (data.readInt() == 0) null else Surface.CREATOR.createFromParcel(data)
                    try {
                        nativeSurface(surface)
                    } finally {
                        surface?.release()
                    }
                }
                else -> return super.onTransact(code, data, reply, flags)
            }
            return true
        }
    }

}

internal object RenderCodecs {
    private val sessions = ConcurrentHashMap<Long, FFmpegSession>()
    private val executor = Executors.newCachedThreadPool()

    /** Exécute les codecs dans le processus du moteur auquel appartient le flux. */
    fun execute(request: String): String {
        val input = JSONObject(request)
        val id = input.optLong("id")
        val arguments = input.optJSONArray("args") ?: JSONArray()
        val args = Array(arguments.length()) { arguments.getString(it) }
        val result = JSONObject()
        when (input.getString("op")) {
            // Ouvrir puis fermer deux fois Kvazaar dans le même processus fait avorter libavcodec.
            "kvazaar" -> result.put("available", "kvazaar" in com.arthenica.ffmpegkit.Packages.getExternalLibraries())
            "start" -> {
                val session = FFmpegKit.executeWithArgumentsAsync(args, {}, executor)
                sessions[session.sessionId] = session
                result.put("id", session.sessionId)
            }
            "cancel" -> sessions.remove(id)?.let {
                if (it.state != SessionState.COMPLETED && it.state != SessionState.FAILED) FFmpegKit.cancel(id)
            }
            "poll" -> {
                val session = requireNotNull(sessions[id])
                if (session.state == SessionState.COMPLETED || session.state == SessionState.FAILED) {
                    result.put("code", session.returnCode?.value ?: -1)
                    result.put("output", session.output.orEmpty() + session.failStackTrace.orEmpty())
                }
            }
            "probe", "test" -> {
                val session = if (input.getString("op") == "probe") FFprobeKit.executeWithArguments(args)
                    else FFmpegKit.executeWithArguments(args)
                result.put("code", session.returnCode?.value ?: -1)
                result.put("output", session.output.orEmpty() + session.failStackTrace.orEmpty())
            }
            else -> error("codec")
        }
        return result.toString()
    }
}
