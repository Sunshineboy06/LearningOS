package com.learningos.android.v2

import android.content.Context
import android.net.Uri
import android.webkit.*
import androidx.webkit.WebViewAssetLoader
import java.io.*
import java.security.MessageDigest
import java.util.Base64

internal const val HOST = "appassets.learningos.local"
internal const val ORIGIN = "https://$HOST"

internal fun denied(code: Int = 403) = WebResourceResponse("text/plain", "UTF-8", code,
    "Unavailable", mapOf("Cache-Control" to "no-store"), "".byteInputStream())

internal class BundleAssetLoader(private val context: Context, private val slot: String) {
    private val loader = WebViewAssetLoader.Builder().setDomain(HOST)
        .addPathHandler("/recordings/") { media("recordings", it) }
        .addPathHandler("/captures/") { media("captures", it) }
        .addPathHandler("/imports/") { media("imports", it) }
        .addPathHandler("/packs/") { serve(it, true) }
        .addPathHandler("/") { serve(it.ifEmpty { "index.html" }, false) }.build()

    fun load(uri: Uri): WebResourceResponse = loader.shouldInterceptRequest(uri) ?: denied(404)

    private fun media(folder: String, path: String): WebResourceResponse {
        if (!safePath(path)) return denied()
        val root = File(context.filesDir, folder)
        val file = File(root, path)
        val mime = mediaMime(file.extension) ?: return denied()
        return try {
            if (!file.canonicalFile.toPath().startsWith(root.canonicalFile.toPath()) || !file.isFile) return denied(404)
            WebResourceResponse(mime, null, 200, "OK", mapOf("Cache-Control" to "no-store",
                "Content-Security-Policy" to "default-src 'none'; sandbox", "X-Content-Type-Options" to "nosniff",
                "Content-Length" to file.length().toString()), file.inputStream())
        } catch (_: IOException) { denied(404) }
    }

    private fun serve(path: String, pack: Boolean): WebResourceResponse {
        if (!safePath(path)) return denied()
        val dir = File(context.filesDir, if (pack) "packs" else "bundles/$slot")
        val file = File(dir, path)
        if (!file.canonicalFile.toPath().startsWith(dir.canonicalFile.toPath())) return denied()
        var stream: InputStream = try {
            when {
                !pack && path == "__lo_companion.js" -> context.assets.open("companion.js")
                file.isFile && (pack || slot != "builtin") -> file.inputStream()
                pack -> return denied(404)
                else -> context.assets.open("www/$path")
            }
        } catch (_: IOException) { return denied(404) }
        val mime = if (pack) "application/octet-stream" else when (val ext = path.substringAfterLast('.')) {
            "js", "mjs" -> "text/javascript"
            "html" -> "text/html"
            "css" -> "text/css"
            "json" -> "application/json"
            "wasm" -> "application/wasm"
            else -> MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext) ?: "application/octet-stream"
        }
        var hashes = ""
        if (!pack && path == "index.html") {
            val html = stream.bufferedReader().use { it.readText() }.replace("\r\n", "\n")
            // Authorize only the signed/built-in startup scripts. Run the LAN adapter before modules.
            hashes = Regex("(?is)<script>(.*?)</script>").findAll(html).joinToString(" ") {
                val digest = MessageDigest.getInstance("SHA-256").digest(it.groupValues[1].toByteArray())
                "'sha256-${Base64.getEncoder().encodeToString(digest)}'"
            }
            stream = html.replaceFirst("<head>", "<head><script src=\"/__lo_companion.js\"></script>").byteInputStream()
        }
        val csp = "default-src 'self'; script-src 'self' $hashes; style-src 'self' 'unsafe-inline'; " +
            "img-src 'self' data: blob:; media-src 'self' blob: data:; worker-src 'self' blob:; " +
            "connect-src 'self' https: blob:; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'"
        return WebResourceResponse(mime, if (mime.startsWith("text/")) "UTF-8" else null, 200, "OK",
            mapOf("Cache-Control" to "no-store", "Content-Security-Policy" to csp, "X-Content-Type-Options" to "nosniff"), stream)
    }
}
