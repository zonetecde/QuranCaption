package com.qurancaption.recitation

import com.sun.jna.Library
import com.sun.jna.Native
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
    /** Libère les artefacts UTF-8. */
    fun qrtt_string_free(value: Pointer)
    /** Libère le moteur. */
    fun qrtt_engine_free(engine: Pointer)
}

object Aligner {
    private val api by lazy {
        val loader = Aligner::class.java.classLoader as dalvik.system.BaseDexClassLoader
        val ort = checkNotNull(loader.findLibrary("onnxruntime"))
        android.system.Os.setenv("ORT_DYLIB_PATH", ort, true)
        System.load(ort)
        Native.load(checkNotNull(loader.findLibrary("qrtt_vad")), Qrtt::class.java).also { check(it.qrtt_abi_version() == 1) }
    }

    /** Renvoie uniquement les segments utiles au processus Tauri. */
    @JvmStatic
    @Synchronized
    fun run(root: String, audio: String): String {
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
