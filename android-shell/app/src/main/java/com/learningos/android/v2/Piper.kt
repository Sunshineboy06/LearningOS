package com.learningos.android.v2

import android.content.Context
import com.k2fsa.sherpa.onnx.OfflineTts
import com.k2fsa.sherpa.onnx.OfflineTtsConfig
import java.io.File
import org.json.JSONObject
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

// All uses and timers run on the same executor. Never free JNI state during generate().
internal class VoiceCache<T : Any>(
    private val schedule: (Long, () -> Unit) -> (() -> Unit),
    private val release: (T) -> Unit
) {
    private var key: String? = null
    private var loaded: T? = null
    private var cancel: (() -> Unit)? = null

    private fun clear() {
        val previous = loaded
        loaded = null
        key = null
        cancel = null
        previous?.let(release)
    }

    fun use(voice: String, load: () -> T, render: (T) -> Unit) {
        cancel?.invoke()
        if (voice != key) clear()
        try {
            val engine = loaded ?: load().also { loaded = it; key = voice }
            render(engine)
            cancel = schedule(30_000L, ::clear)
        } catch (e: Throwable) {
            clear()
            throw e
        }
    }
}

internal object Piper {
    private const val BUILTIN = "packs/tts-ljspeech"
    val worker = Executors.newSingleThreadScheduledExecutor()
    private val cache = VoiceCache<OfflineTts>({ delay, action ->
        val future = worker.schedule(Runnable(action), delay, TimeUnit.MILLISECONDS)
        return@VoiceCache { future.cancel(false) }
    }, OfflineTts::release)

    // eSpeak opens its dictionaries by filesystem path, even for an APK-backed ONNX model.
    private fun dictionaries(context: Context): File {
        val root = File(context.noBackupFilesDir, "espeak-3dfb4b75")
        val data = File(root, "espeak-ng-data")
        val ready = File(root, ".ready")
        if (!ready.isFile) {
            fun copy(path: String, target: File) {
                val children = context.assets.list(path).orEmpty()
                if (children.isEmpty()) {
                    context.assets.open(path).use { input -> target.outputStream().use { input.copyTo(it) } }
                } else {
                    target.mkdirs()
                    for (name in children) copy("$path/$name", File(target, name))
                }
            }
            copy("$BUILTIN/espeak-ng-data", data)
            check(ready.createNewFile())
        }
        return data
    }

    internal fun config(root: String, name: String, dictionaries: String, settings: JSONObject) =
        OfflineTtsConfig().apply {
            model.numThreads = 2
            model.vits.apply {
                model = "$root/$name"
                tokens = "$root/tokens.txt"
                dataDir = dictionaries
                fun scale(key: String, default: Double) = settings.optDouble(key, default)
                    .toFloat().also { require(it.isFinite() && it in 0f..2f) }
                noiseScale = scale("noise_scale", 0.667)
                noiseScaleW = scale("noise_w", 0.8)
                lengthScale = scale("length_scale", 1.0).also { require(it > 0f) }
            }
        }

    fun render(context: Context, voice: String, text: String, rate: Float, file: File) {
        val external = voice == "joe"
        val dir = File(context.filesDir, "packs/tts-joe")
        val root = if (external) dir.path else BUILTIN
        val model = if (external) requireNotNull(voiceFiles(dir)) else "en_US-ljspeech-medium.onnx"
        val key = if (external) "$model:" + File(dir, model).lastModified() else voice
        cache.use(key, {
            val settings = if (external) {
                val json = File(dir, "$model.json")
                require(json.length() <= 1024 * 1024)
                if (json.isFile) JSONObject(json.readText()) else JSONObject()
            } else context.assets.open("$root/$model.json").bufferedReader().use { JSONObject(it.readText()) }
            val config = config(root, model, dictionaries(context).path, settings.optJSONObject("inference") ?: JSONObject())
            OfflineTts(if (external) null else context.assets, config)
        }) { engine ->
            val audio = engine.generate(text, 0, rate)
            check(audio.samples.isNotEmpty() && audio.save(file.path))
        }
    }
}
