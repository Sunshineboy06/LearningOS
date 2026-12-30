package com.learningos.android.v2

import android.media.AudioFormat
import android.media.MediaCodec
import android.media.MediaExtractor
import android.media.MediaFormat
import com.k2fsa.sherpa.onnx.OfflineRecognizer
import com.k2fsa.sherpa.onnx.OfflineRecognizerConfig
import java.io.ByteArrayOutputStream
import java.io.File
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledFuture
import java.util.concurrent.TimeUnit

private const val ASR_PACK_DIR = "packs/sensevoice-small-int8"
private const val ASR_SAMPLE_RATE = 16000
private const val ASR_IDLE_RELEASE_MS = 120_000L
private val ASR_FILE_PATTERN = Regex("[a-zA-Z0-9_.-]{1,160}")

internal fun localAsrModelFile(files: File): File? {
    val dir = File(files, ASR_PACK_DIR)
    val model = File(dir, "model.int8.onnx")
    val tokens = File(dir, "tokens.txt")
    return if (model.isFile && model.length() > 0 && tokens.isFile && tokens.length() > 0) model else null
}

internal fun localAsrRecordingFile(files: File, key: String, fileName: String): File {
    sessionKey(key)
    require(fileName.matches(ASR_FILE_PATTERN) && fileName != "." && fileName != "..") { "录音文件名无效" }
    val dir = File(files, "recordings/$key")
    val file = File(dir, fileName)
    require(file.canonicalFile.parentFile == dir.canonicalFile) { "录音文件无效" }
    require(file.isFile) { "找不到对应的录音分段" }
    return file
}

internal fun localAsrLanguage(value: String): String = when (value.trim().lowercase()) {
    "zh", "en", "ja", "ko", "yue" -> value.trim().lowercase()
    else -> "auto"
}

internal fun pcmToMono(bytes: ByteArray, encoding: Int, channels: Int): FloatArray {
    val ch = channels.coerceAtLeast(1)
    if (encoding == AudioFormat.ENCODING_PCM_FLOAT) {
        val frames = bytes.size / (4 * ch)
        val out = FloatArray(frames)
        val view = ByteBuffer.wrap(bytes).order(ByteOrder.LITTLE_ENDIAN).asFloatBuffer()
        for (i in 0 until frames) {
            var sum = 0f
            for (c in 0 until ch) sum += view.get(i * ch + c)
            out[i] = (sum / ch).coerceIn(-1f, 1f)
        }
        return out
    }
    val frames = bytes.size / (2 * ch)
    val out = FloatArray(frames)
    var offset = 0
    for (i in 0 until frames) {
        var sum = 0f
        for (c in 0 until ch) {
            val lo = bytes[offset++].toInt() and 0xff
            val hi = bytes[offset++].toInt()
            sum += ((hi shl 8) or lo).toShort() / 32768f
        }
        out[i] = (sum / ch).coerceIn(-1f, 1f)
    }
    return out
}

internal fun resampleLinear(input: FloatArray, fromRate: Int, toRate: Int): FloatArray {
    if (input.isEmpty() || fromRate <= 0 || toRate <= 0) return FloatArray(0)
    if (fromRate == toRate) return input
    val ratio = fromRate.toDouble() / toRate.toDouble()
    val size = maxOf(1, (input.size / ratio).toInt())
    val out = FloatArray(size)
    for (i in 0 until size) {
        val pos = i * ratio
        val i0 = pos.toInt().coerceIn(0, input.size - 1)
        val i1 = minOf(i0 + 1, input.size - 1)
        val frac = (pos - i0).toFloat()
        out[i] = input[i0] * (1f - frac) + input[i1] * frac
    }
    return out
}

internal fun decodeRecordingToSamples(file: File): FloatArray {
    val extractor = MediaExtractor()
    var decoder: MediaCodec? = null
    try {
        extractor.setDataSource(file.absolutePath)
        var track = -1
        var format: MediaFormat? = null
        for (i in 0 until extractor.trackCount) {
            val candidate = extractor.getTrackFormat(i)
            val mime = candidate.getString(MediaFormat.KEY_MIME) ?: continue
            if (mime.startsWith("audio/")) {
                track = i
                format = candidate
                break
            }
        }
        val fmt = format ?: error("找不到音频轨道")
        require(track >= 0) { "找不到音频轨道" }
        extractor.selectTrack(track)
        val codec = MediaCodec.createDecoderByType(fmt.getString(MediaFormat.KEY_MIME)!!)
        decoder = codec
        codec.configure(fmt, null, null, 0)
        codec.start()
        var sampleRate = if (fmt.containsKey(MediaFormat.KEY_SAMPLE_RATE)) {
            fmt.getInteger(MediaFormat.KEY_SAMPLE_RATE)
        } else ASR_SAMPLE_RATE
        var channels = if (fmt.containsKey(MediaFormat.KEY_CHANNEL_COUNT)) {
            fmt.getInteger(MediaFormat.KEY_CHANNEL_COUNT)
        } else 1
        var encoding = if (fmt.containsKey(MediaFormat.KEY_PCM_ENCODING)) {
            fmt.getInteger(MediaFormat.KEY_PCM_ENCODING)
        } else AudioFormat.ENCODING_PCM_16BIT
        val pcm = ByteArrayOutputStream()
        val info = MediaCodec.BufferInfo()
        var inputDone = false
        var outputDone = false
        while (!outputDone) {
            if (!inputDone) {
                val inIndex = codec.dequeueInputBuffer(10_000)
                if (inIndex >= 0) {
                    val buffer = codec.getInputBuffer(inIndex)!!
                    val size = extractor.readSampleData(buffer, 0)
                    if (size < 0) {
                        codec.queueInputBuffer(inIndex, 0, 0, 0, MediaCodec.BUFFER_FLAG_END_OF_STREAM)
                        inputDone = true
                    } else {
                        codec.queueInputBuffer(inIndex, 0, size, extractor.sampleTime, 0)
                        extractor.advance()
                    }
                }
            }
            val outIndex = codec.dequeueOutputBuffer(info, 10_000)
            if (outIndex >= 0) {
                if (info.size > 0) {
                    val buffer = codec.getOutputBuffer(outIndex)!!
                    buffer.position(info.offset)
                    buffer.limit(info.offset + info.size)
                    val chunk = ByteArray(info.size)
                    buffer.get(chunk)
                    pcm.write(chunk)
                }
                codec.releaseOutputBuffer(outIndex, false)
                if ((info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0) outputDone = true
            } else if (outIndex == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
                val outFormat = codec.outputFormat
                if (outFormat.containsKey(MediaFormat.KEY_SAMPLE_RATE)) {
                    sampleRate = outFormat.getInteger(MediaFormat.KEY_SAMPLE_RATE)
                }
                if (outFormat.containsKey(MediaFormat.KEY_CHANNEL_COUNT)) {
                    channels = outFormat.getInteger(MediaFormat.KEY_CHANNEL_COUNT)
                }
                if (outFormat.containsKey(MediaFormat.KEY_PCM_ENCODING)) {
                    encoding = outFormat.getInteger(MediaFormat.KEY_PCM_ENCODING)
                }
            }
        }
        val mono = pcmToMono(pcm.toByteArray(), encoding, channels)
        return resampleLinear(mono, sampleRate, ASR_SAMPLE_RATE)
    } finally {
        runCatching { decoder?.stop() }
        runCatching { decoder?.release() }
        runCatching { extractor.release() }
    }
}

internal object LocalAsr {
    private val worker = Executors.newSingleThreadScheduledExecutor()
    private var recognizer: OfflineRecognizer? = null
    private var recognizerKey: String? = null
    private var releaseTask: ScheduledFuture<*>? = null

    fun available(files: File): Boolean = localAsrModelFile(files) != null

    private fun clear() {
        releaseTask?.cancel(false)
        releaseTask = null
        recognizer?.release()
        recognizer = null
        recognizerKey = null
    }

    private fun buildConfig(model: File, language: String): OfflineRecognizerConfig =
        OfflineRecognizerConfig().apply {
            featConfig.sampleRate = ASR_SAMPLE_RATE
            featConfig.featureDim = 80
            decodingMethod = "greedy_search"
            modelConfig.apply {
                tokens = File(model.parentFile, "tokens.txt").path
                numThreads = 2
                provider = "cpu"
                debug = false
                senseVoice.apply {
                    this.model = model.path
                    this.language = language
                    useInverseTextNormalization = true
                }
            }
        }

    private fun load(model: File, language: String): OfflineRecognizer {
        val key = "${model.path}:${model.lastModified()}:$language"
        recognizer?.let { if (recognizerKey == key) return it }
        clear()
        val engine = OfflineRecognizer(null, buildConfig(model, language))
        recognizer = engine
        recognizerKey = key
        return engine
    }

    private fun scheduleRelease() {
        releaseTask?.cancel(false)
        releaseTask = worker.schedule({ clear() }, ASR_IDLE_RELEASE_MS, TimeUnit.MILLISECONDS)
    }

    fun transcribeAsync(
        files: File,
        key: String,
        fileName: String,
        language: String,
        callback: (String?, String?) -> Unit
    ) {
        worker.execute {
            val result = runCatching {
                val model = localAsrModelFile(files) ?: error("未安装本地转写引擎")
                val file = localAsrRecordingFile(files, key, fileName)
                val samples = decodeRecordingToSamples(file)
                if (samples.isEmpty()) "" else {
                    val engine = load(model, localAsrLanguage(language))
                    val stream = engine.createStream()
                    try {
                        stream.acceptWaveform(samples, ASR_SAMPLE_RATE)
                        engine.decode(stream)
                        engine.getResult(stream).text.trim()
                    } finally {
                        stream.release()
                    }
                }
            }
            if (result.isSuccess) {
                scheduleRelease()
                callback(result.getOrNull() ?: "", null)
            } else {
                clear()
                callback(
                    null,
                    result.exceptionOrNull()?.message?.takeIf { it.isNotBlank() } ?: "本地引擎转写失败"
                )
            }
        }
    }
}
