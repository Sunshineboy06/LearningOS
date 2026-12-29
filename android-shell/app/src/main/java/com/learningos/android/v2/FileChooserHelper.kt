package com.learningos.android.v2

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.provider.OpenableColumns
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.content.FileProvider
import java.io.File
import java.util.UUID

private val PICKER_EXTENSIONS = setOf(
    "pdf", "docx", "txt", "md", "markdown", "html", "htm",
    "jpg", "jpeg", "png", "webp", "gif", "bmp", "heic", "avif"
)

private fun extensionForMime(mime: String?): String? {
    val clean = mime?.substringBefore(';')?.trim()?.lowercase().orEmpty()
    return when {
        clean == "application/pdf" -> "pdf"
        clean == "application/vnd.openxmlformats-officedocument.wordprocessingml.document" -> "docx"
        clean == "text/plain" -> "txt"
        clean == "text/markdown" -> "md"
        clean == "text/html" || clean == "application/xhtml+xml" -> "html"
        clean == "image/jpeg" -> "jpg"
        clean == "image/png" -> "png"
        clean == "image/webp" -> "webp"
        clean == "image/gif" -> "gif"
        clean == "image/bmp" -> "bmp"
        clean == "image/heic" -> "heic"
        clean == "image/avif" -> "avif"
        else -> null
    }
}

internal fun chooserMimeTypes(acceptTypes: List<String>?): List<String> {
    val out = LinkedHashSet<String>()
    for (raw in acceptTypes.orEmpty()) {
        val token = raw.trim().lowercase()
        if (token.isEmpty()) continue
        when {
            token == "*/*" -> return emptyList()
            token.startsWith(".") -> {
                val mime = when (token.removePrefix(".")) {
                    "pdf" -> "application/pdf"
                    "docx" -> "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                    "txt" -> "text/plain"
                    "md", "markdown" -> "text/markdown"
                    "html", "htm" -> "text/html"
                    "jpg", "jpeg" -> "image/jpeg"
                    "png" -> "image/png"
                    "webp" -> "image/webp"
                    "gif" -> "image/gif"
                    "bmp" -> "image/bmp"
                    "heic" -> "image/heic"
                    "avif" -> "image/avif"
                    else -> null
                }
                if (mime != null) out.add(mime)
            }
            token.contains('/') -> out.add(token)
        }
    }
    return out.toList()
}

internal fun chooserSelectionUris(clipUris: List<String?>, dataUri: String?): List<String> {
    val out = LinkedHashSet<String>()
    for (raw in clipUris + listOf(dataUri)) {
        val value = raw?.trim().orEmpty()
        if (value.startsWith("content://")) out.add(value)
    }
    return out.take(20)
}

internal fun safePickerName(rawName: String?, mime: String?): String {
    val cleaned = rawName.orEmpty()
        .substringAfterLast('/')
        .substringAfterLast('\\')
        .replace(Regex("[\\u0000-\\u001f\\u007f\"*?<>|:]"), "_")
        .trim()
        .trim('.')
    val ext = cleaned.substringAfterLast('.', "").lowercase().takeIf { it in PICKER_EXTENSIONS }
    val stemRaw = if (ext != null) cleaned.dropLast(ext.length + 1) else cleaned
    val stem = stemRaw.replace(Regex("\\s+"), " ").trim().take(80).ifEmpty { "document" }
    val finalExt = ext ?: extensionForMime(mime) ?: "bin"
    return "$stem.$finalExt"
}

internal class FileChooserHelper(private val host: MainActivity) {
    private var pending: ValueCallback<Array<Uri>>? = null
    private val launcher = host.registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
        val callback = pending
        pending = null
        if (callback == null) return@registerForActivityResult
        val data = result.data
        if (result.resultCode != Activity.RESULT_OK || data == null) {
            callback.onReceiveValue(null)
            return@registerForActivityResult
        }
        val clip = (0 until (data.clipData?.itemCount ?: 0)).map {
            data.clipData?.getItemAt(it)?.uri?.toString()
        }
        val uris = chooserSelectionUris(clip, data.data?.toString())
        val files = uris.mapNotNull { raw -> runCatching { copyToPicker(Uri.parse(raw)) }.getOrNull() }
        callback.onReceiveValue(
            if (files.isEmpty()) null
            else files.map { FileProvider.getUriForFile(host, host.packageName + ".board", it) }.toTypedArray()
        )
    }

    fun open(params: WebChromeClient.FileChooserParams, callback: ValueCallback<Array<Uri>>): Boolean {
        pending?.onReceiveValue(null)
        pending = callback
        val mimes = chooserMimeTypes(params.acceptTypes?.toList())
        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT)
            .addCategory(Intent.CATEGORY_OPENABLE)
            .setType("*/*")
            .putExtra(Intent.EXTRA_ALLOW_MULTIPLE,
                params.mode == WebChromeClient.FileChooserParams.MODE_OPEN_MULTIPLE)
        if (mimes.isNotEmpty()) intent.putExtra(Intent.EXTRA_MIME_TYPES, mimes.toTypedArray())
        return runCatching {
            launcher.launch(intent)
            true
        }.getOrElse {
            pending = null
            callback.onReceiveValue(null)
            false
        }
    }

    private fun copyToPicker(uri: Uri): File? {
        if (uri.scheme != "content") return null
        val resolver = host.contentResolver
        val name = runCatching {
            resolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use {
                if (it.moveToFirst()) it.getString(0) else null
            }
        }.getOrNull()
        val mime = runCatching { resolver.getType(uri) }.getOrNull()
        val root = File(host.filesDir, "picker").apply { mkdirs() }
        cleanupPicker(root)
        val dir = File(root, UUID.randomUUID().toString()).apply { mkdirs() }
        val target = File(dir, safePickerName(name, mime))
        val temp = File(dir, target.name + ".part")
        return try {
            val input = resolver.openInputStream(uri) ?: return null
            input.use { stream ->
                temp.outputStream().use { out ->
                    stream.copyBounded(out, minOf(1024L shl 20, storageBudget(root)))
                }
            }
            if (!temp.renameTo(target)) {
                temp.delete()
                null
            } else {
                target
            }
        } catch (_: Exception) {
            temp.delete()
            null
        }
    }

    private fun cleanupPicker(root: File) {
        val cutoff = System.currentTimeMillis() - 24L * 60 * 60 * 1000
        runCatching {
            root.listFiles()?.forEach { entry ->
                if (entry.isDirectory && entry.lastModified() < cutoff) entry.deleteRecursively()
            }
        }
    }
}
