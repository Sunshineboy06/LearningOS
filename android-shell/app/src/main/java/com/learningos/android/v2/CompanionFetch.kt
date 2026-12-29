package com.learningos.android.v2

import android.webkit.JavascriptInterface
import android.webkit.WebResourceResponse
import java.io.File
import java.net.URI
import java.util.Base64
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap

// Single-use handles keep tokens and request bodies out of WebView URLs and history.
// WebResourceResponse streams downloads; WebView interception alone cannot read PUT bodies.
internal class CompanionFetch(private val cache: File) {
    private class Call(val uri: URI, val method: String, val fields: Map<String, String>, val file: File)
    private val calls = ConcurrentHashMap<String, Call>()

    @JavascriptInterface fun prepare(url: String, method: String, json: String): String = runCatching {
        val uri = endpoint(url)
        require(uri.scheme == "http" && uri.path.startsWith("/api/v1/"))
        val id = UUID.randomUUID().toString()
        calls[id] = Call(uri, method, headers(json), File(cache, "upload-$id"))
        id
    }.getOrDefault("")

    @JavascriptInterface fun chunk(id: String, data: String): Boolean = runCatching {
        val call = calls.getValue(id)
        call.file.appendBytes(Base64.getDecoder().decode(data))
        true
    }.getOrDefault(false)

    @JavascriptInterface fun cancel(id: String) { calls.remove(id)?.file?.delete() }
    fun close() { calls.keys.forEach(::cancel) }

    internal fun consume(id: String): Reply? {
        val call = calls.remove(id) ?: return null
        return try {
            val reply = lan(call.uri, call.method, call.fields, call.file.takeIf(File::exists))
            if (reply.code !in 200..599 || reply.code in 300..399) {
                reply.body.close()
                failure("PROTOCOL", "电脑伴侣响应无效或发生重定向")
            } else reply
        } catch (_: Exception) {
            failure("REQUEST", "请检查电脑伴侣请求参数")
        } finally { call.file.delete() }
    }

    fun take(id: String): WebResourceResponse {
        val reply = consume(id) ?: return denied()
        val fields = reply.headers.filterKeys { it in setOf("content-length", "content-range", "etag", "accept-ranges", "content-type") }
        val mime = fields["content-type"]?.substringBefore(';') ?: "application/octet-stream"
        return WebResourceResponse(mime, null, reply.code, "Companion", fields + mapOf(
            "Cache-Control" to "no-store", "Content-Security-Policy" to "default-src 'none'; sandbox",
            "X-Content-Type-Options" to "nosniff"), reply.body)
    }
}
