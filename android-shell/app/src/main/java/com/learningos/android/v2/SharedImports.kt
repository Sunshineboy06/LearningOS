package com.learningos.android.v2

import android.content.Intent
import android.net.Uri
import androidx.core.content.edit
import android.provider.OpenableColumns
import android.widget.Toast
import org.json.JSONArray
import org.json.JSONObject
import java.io.*
import java.util.UUID
import java.util.concurrent.Executors

internal fun InputStream.readHeader(): ByteArray {
    val data = ByteArray(512)
    var n = 0
    while (n < data.size) {
        val count = read(data, n, data.size - n)
        if (count <= 0) break
        n += count
    }
    return data.copyOf(n)
}
internal fun sharedExtension(header: ByteArray): String? {
    val tag = header.toString(Charsets.ISO_8859_1)
    return when {
        tag.startsWith("%PDF-") -> "pdf"
        tag.startsWith("\u00ff\u00d8\u00ff") -> "jpg"
        tag.startsWith("\u0089PNG\r\n\u001a\n") -> "png"
        tag.startsWith("GIF87a") || tag.startsWith("GIF89a") -> "gif"
        tag.startsWith("RIFF") && tag.startsWith("WEBP", 8) -> "webp"
        tag.startsWith("ftypheic", 4) || tag.startsWith("ftypheix", 4) -> "heic"
        tag.startsWith("ftypavif", 4) -> "avif"
        tag.startsWith("BM") -> "bmp"
        else -> null
    }
}

private val HTML_HEADER_PATTERN = Regex(
    "^(?:<!doctype\\s+html|<html(?:\\s|>)|<head(?:\\s|>)|<body(?:\\s|>)|<meta(?:\\s|>)|<title(?:\\s|>)|<!--|<\\?)"
)

internal fun sharedDocumentExtension(header: ByteArray, name: String?, mime: String?): String? {
    val lowerName = name?.trim()?.lowercase().orEmpty()
    val lowerMime = mime?.substringBefore(';')?.trim()?.lowercase().orEmpty()
    val candidate = lowerName.endsWith(".html") || lowerName.endsWith(".htm") ||
        lowerMime == "text/html" || lowerMime == "application/xhtml+xml"
    if (!candidate || header.isEmpty() || header.any { it == 0.toByte() }) return null
    val text = header.toString(Charsets.UTF_8).removePrefix("\uFEFF").trimStart().lowercase()
    return if (HTML_HEADER_PATTERN.containsMatchIn(text)) "html" else null
}

internal class SharedImports(private val host: MainActivity) {
    private val queue by lazy { host.getSharedPreferences("incoming", 0) }
    private val io = Executors.newSingleThreadExecutor()
    fun list() = JSONArray().apply {
        queue.all.values.filterIsInstance<String>().forEach { put(JSONObject(it)) }
    }
    fun acknowledge(id: String) { queue.edit { remove(id) } }
    private var ready = false
    fun page(value: Boolean) {
        ready = value
        if (ready && queue.all.isNotEmpty()) notifyPage()
    }
    private fun notifyPage() {
        if (ready) host.evaluate("window.dispatchEvent(new CustomEvent('lo:shared-files',{detail:JSON.parse(" +
            JSONObject.quote(list().toString()) + ")}))")
    }
    @Suppress("DEPRECATION")
    fun accept(intent: Intent) {
        val inputs = runCatching {
            when (intent.action) {
                Intent.ACTION_VIEW -> listOfNotNull(intent.data)
                Intent.ACTION_SEND -> listOfNotNull(intent.getParcelableExtra<Uri>(Intent.EXTRA_STREAM)
                    ?: intent.clipData?.getItemAt(0)?.uri)
                Intent.ACTION_SEND_MULTIPLE -> intent.getParcelableArrayListExtra<android.os.Parcelable>(Intent.EXTRA_STREAM)
                    .orEmpty().filterIsInstance<Uri>()
                else -> return
            }.distinct()
        }.getOrDefault(emptyList())
        io.execute {
            var failed = inputs.isEmpty()
            for (uri in inputs) {
                if (runCatching { copy(uri) }.isFailure) failed = true
            }
            host.runOnUiThread {
                if (!host.isDestroyed) {
                    notifyPage()
                    if (failed) Toast.makeText(host, "部分文件无法导入，请检查格式、空间和读取权限", Toast.LENGTH_LONG).show()
                }
            }
        }
    }
    private fun copy(uri: Uri) {
        require(uri.scheme == "content" && uri.authority?.substringAfterLast('@') != host.packageName + ".board")
        val resolver = host.contentResolver
        val name = runCatching {
            resolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use {
                if (it.moveToFirst()) it.getString(0)?.take(240) else null
            }
        }.getOrNull()
        val id = UUID.randomUUID().toString()
        val dir = File(host.filesDir, "imports").apply { mkdirs() }
        val temp = File(dir, "$id.part")
        try {
            val mime = runCatching { resolver.getType(uri) }.getOrNull()
            val ext = checkNotNull(resolver.openInputStream(uri)).buffered().use { stream ->
                stream.mark(512)
                val header = stream.readHeader()
                val kind = requireNotNull(sharedExtension(header) ?: sharedDocumentExtension(header, name, mime))
                stream.reset()
                temp.outputStream().use { stream.copyBounded(it, minOf(1024L shl 20, storageBudget(dir))) }
                kind
            }
            val file = File(dir, "$id.$ext")
            check(temp.renameTo(file))
            val record = JSONObject().put("id", id).put("name", name ?: file.name)
                .put("localUrl", "$ORIGIN/imports/${file.name}").put("bytes", file.length())
                .put("mimeType", mediaMime(ext))
            queue.edit { putString(id, record.toString()) }
        } finally { temp.delete() }
    }
    fun close() = io.shutdown()
}

internal fun mediaMime(ext: String) = when (ext) {
    "pdf" -> "application/pdf"
    "jpg" -> "image/jpeg"
    "png", "webp", "gif", "heic", "avif", "bmp" -> "image/$ext"
    "m4a" -> "audio/mp4"
    "ogg" -> "audio/ogg"
    "html" -> "text/html"
    else -> null
}
