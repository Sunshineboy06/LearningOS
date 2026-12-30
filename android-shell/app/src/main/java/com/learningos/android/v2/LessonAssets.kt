package com.learningos.android.v2

import org.json.JSONArray
import org.json.JSONObject
import java.io.File

private val ASSET_SESSION = Regex("[a-zA-Z0-9_.-]{1,160}")
private const val OGG_OPUS_SAMPLE_RATE = 48000L
private const val OGG_MAX_PARSE_BYTES = 4 * 1024 * 1024

private data class AssetBucket(
    val recordings: MutableList<JSONObject> = mutableListOf(),
    val photos: MutableList<JSONObject> = mutableListOf(),
    var latest: Long = 0
)

/**
 * MediaRecorder 生成的 Ogg/Opus 分段头里没有写总时长，WebView 因此把 duration 视为 Infinity/NaN。
 * Ogg 最后一页的 granule position 即 Opus 以 48kHz 计的采样总数，直接换算毫秒。
 */
internal fun oggOpusDurationMs(file: File): Long? {
    if (!file.isFile) return null
    val length = file.length()
    if (length < 32 || length > OGG_MAX_PARSE_BYTES) return null
    val data = try {
        file.readBytes()
    } catch (_: Exception) {
        return null
    }
    val headProbe = String(data, 0, minOf(data.size, 128), Charsets.ISO_8859_1)
    if (!headProbe.contains("OpusHead")) return null
    for (offset in data.size - 27 downTo 0) {
        if (data[offset] != 'O'.code.toByte() ||
            data[offset + 1] != 'g'.code.toByte() ||
            data[offset + 2] != 'g'.code.toByte() ||
            data[offset + 3] != 'S'.code.toByte()
        ) continue
        if (data[offset + 4].toInt() != 0) continue
        val segCount = data[offset + 26].toInt() and 0xFF
        if (offset + 27 + segCount > data.size) continue
        var bodyLen = 0
        for (i in 0 until segCount) bodyLen += data[offset + 27 + i].toInt() and 0xFF
        if (offset + 27 + segCount + bodyLen != data.size) continue
        var granule = 0L
        for (i in 7 downTo 0) {
            granule = (granule shl 8) or (data[offset + 6 + i].toLong() and 0xFF)
        }
        if (granule > 0) return granule * 1000L / OGG_OPUS_SAMPLE_RATE
    }
    return null
}

/** 扫描本机保存的课堂录音分段与板书照片，按课堂会话聚合（旧版单文件也同样可见）。 */
internal fun scanClassAssets(root: File, origin: String = ORIGIN): JSONArray {
    val buckets = sortedMapOf<String, AssetBucket>()
    fun collect(folder: String, withDuration: Boolean, pick: (AssetBucket) -> MutableList<JSONObject>) {
        File(root, folder).listFiles().orEmpty().filter { it.isDirectory }.forEach { dir ->
            val sid = dir.name
            if (!ASSET_SESSION.matches(sid) || sid == "." || sid == "..") return@forEach
            dir.listFiles().orEmpty().filter { it.isFile && mediaMime(it.extension) != null }.forEach { file ->
                val item = JSONObject()
                    .put("fileName", file.name)
                    .put("url", "$origin/$folder/$sid/${file.name}")
                    .put("bytes", file.length())
                    .put("modifiedAt", file.lastModified())
                if (withDuration && file.extension.lowercase() in setOf("ogg", "opus")) {
                    oggOpusDurationMs(file)?.let { item.put("durationMs", it) }
                }
                val bucket = buckets.getOrPut(sid) { AssetBucket() }
                pick(bucket).add(item)
                bucket.latest = maxOf(bucket.latest, file.lastModified())
            }
        }
    }
    collect("recordings", true) { it.recordings }
    collect("captures", false) { it.photos }
    return JSONArray().apply {
        buckets.entries.sortedByDescending { it.value.latest }.forEach { (sid, bucket) ->
            bucket.recordings.sortBy { it.optString("fileName") }
            bucket.photos.sortBy { it.optString("fileName") }
            put(
                JSONObject()
                    .put("sessionId", sid)
                    .put("recordings", JSONArray(bucket.recordings.toList()))
                    .put("photos", JSONArray(bucket.photos.toList()))
            )
        }
    }
}
