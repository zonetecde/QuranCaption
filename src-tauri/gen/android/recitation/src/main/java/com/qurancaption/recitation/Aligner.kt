package com.qurancaption.recitation

import com.sun.jna.Library
import com.sun.jna.Native
import com.sun.jna.NativeLibrary
import com.sun.jna.Pointer
import org.json.JSONObject

/** ABI v1 du port Rust. Les pointeurs restent dans le module installé par Play. */
interface Qrtt : Library {
    /** Version de l’interface C. */
    fun qrtt_abi_version(): Int
    /** Ouvre les références Hafs. */
    fun qrtt_engine_new(root: String, reading: String, penalty: Float, threads: Int): Pointer?
    /** Indique le chemin local d’un fichier vérifié. */
    fun qrtt_engine_set(engine: Pointer, key: String, path: String): Int
    /** Aligne le WAV mono du montage. */
    fun qrtt_run_file(engine: Pointer, audio: String): Pointer?
    /** Ouvre une session persistante de forcage CTC. */
    fun qrtt_words_new(root: String): Pointer?
    /** Aligne la séquence de références attendue sur le WAV. */
    fun qrtt_words_run(engine: Pointer, audio: String, words: String): Pointer?
    /** Libère les ressources du moteur ciblé. */
    fun qrtt_words_free(engine: Pointer)
    /** Libère les artefacts UTF-8. */
    fun qrtt_string_free(value: Pointer)
    /** Libère le moteur. */
    fun qrtt_engine_free(engine: Pointer)
}

object Aligner {
    private val libraryPath by lazy {
        val loader = Aligner::class.java.classLoader as dalvik.system.BaseDexClassLoader
        checkNotNull(loader.findLibrary("qrtt_vad"))
    }

    private val api by lazy {
        val loader = Aligner::class.java.classLoader as dalvik.system.BaseDexClassLoader
        val ort = checkNotNull(loader.findLibrary("onnxruntime"))
        android.system.Os.setenv("ORT_DYLIB_PATH", ort, true)
        System.load(ort)
        Native.load(libraryPath, Qrtt::class.java).also { check(it.qrtt_abi_version() == 1) }
    }

    private var wordEngine: Pointer? = null
    private var wordRoot: String? = null
    private val cleanup = java.util.concurrent.ScheduledThreadPoolExecutor(1).apply {
        removeOnCancelPolicy = true
    }
    private var cleanupTask: java.util.concurrent.Future<*>? = null

    /** Détecte l'alignement ciblé dans le binaire sans charger les poids. */
    @JvmStatic
    fun supportsWordAlignment(): Boolean {
        // Charge d'abord ORT comme pour la segmentation.
        api
        return runCatching {
            NativeLibrary.getInstance(libraryPath).getFunction("qrtt_words_run") != null
        }.getOrDefault(false)
    }

    /** Libère la mémoire du modèle lorsque la segmentation des mots est terminée. */
    @Synchronized
    private fun releaseWords() {
        wordEngine?.let(api::qrtt_words_free)
        wordEngine = null
        wordRoot = null
    }

    /** Réutilise Zipformer pour les passages suivants, avec libération après inactivité. */
    @JvmStatic
    @Synchronized
    fun alignWords(root: String, audio: String, words: String): String {
        check(supportsWordAlignment()) { "QRTT targeted engine unavailable" }
        cleanupTask?.cancel(false)
        if (wordRoot != root) releaseWords()
        val engine = wordEngine ?: checkNotNull(api.qrtt_words_new(root)).also {
            wordEngine = it
            wordRoot = root
        }
        try {
            val result = checkNotNull(api.qrtt_words_run(engine, audio, words))
            try {
                val response = JSONObject(result.getString(0, "UTF-8"))
                check(!response.has("error")) { response.getString("error") }
                return response.toString()
            } finally {
                api.qrtt_string_free(result)
            }
        } finally {
            cleanupTask = cleanup.schedule({ releaseWords() }, 60, java.util.concurrent.TimeUnit.SECONDS)
        }
    }

    /** Renvoie uniquement les segments utiles au processus Tauri. */
    @JvmStatic
    @Synchronized
    fun run(root: String, audio: String): String {
        cleanupTask?.cancel(false)
        releaseWords()
        val engine = checkNotNull(api.qrtt_engine_new(root, "hafs", 4f, 1))
        try {
            for ((key, file) in mapOf("model" to "vad.onnx", "zip_model" to "zip.onnx", "tokens" to "tokens.txt")) {
                check(api.qrtt_engine_set(engine, key, "$root/$file") == 0)
            }
            val result = checkNotNull(api.qrtt_run_file(engine, audio))
            try {
                val response = JSONObject(result.getString(0, "UTF-8"))
                check(response.getBoolean("ok")) { response.optString("error") }
                val artifacts = response.getJSONObject("artifacts")
                return artifacts.getJSONObject("qurancaption_segments.json").toString()
            } finally {
                api.qrtt_string_free(result)
            }
        } finally {
            api.qrtt_engine_free(engine)
        }
    }
}
