@file:Suppress("DEPRECATION")

package com.learningos.android.v2

import org.apache.http.impl.DefaultHttpClientConnection
import org.apache.http.message.BasicHttpEntityEnclosingRequest
import org.apache.http.entity.FileEntity
import org.apache.http.params.BasicHttpParams
import org.json.JSONObject
import java.io.*
import java.net.*
import java.nio.charset.StandardCharsets
import java.util.Locale
import javax.net.ssl.HttpsURLConnection

internal fun privateIp(host: String): Boolean {
    val octets = host.split('.').map { part ->
        val n = part.toIntOrNull() ?: return false
        if (n !in 0..255 || part != n.toString()) return false
        n
    }
    return octets.size == 4 && (octets[0] in listOf(10, 127) ||
        octets[0] == 172 && octets[1] in 16..31 || octets[0] == 192 && octets[1] == 168 ||
        octets[0] == 100 && octets[1] in 64..127)
}

internal fun endpoint(value: String): URI {
    val uri = URI(value)
    require(uri.host != null && uri.userInfo == null && uri.fragment == null &&
        (uri.port == -1 || uri.port in 1..65535))
    require(uri.scheme == "https" || uri.scheme == "http" && privateIp(uri.host))
    return uri
}

internal fun headers(json: String): Map<String, String> {
    val obj = JSONObject(json)
    val allowed = setOf("authorization", "x-lo-device-id", "range", "content-type", "accept", "if-none-match", "if-range")
    return obj.keys().asSequence()
        .map { it.lowercase(Locale.ROOT) to obj.getString(it) }
        .filter { (key, _) -> key in allowed }
        .associate { (key, value) ->
            require(value.none(Char::isISOControl))
            key to value
        }
}

private fun closing(input: InputStream, cleanup: () -> Unit) = object : FilterInputStream(input) {
    override fun close() { try { super.close() } finally { cleanup() } }
}

internal class Reply(val code: Int, val headers: Map<String, String>, val body: InputStream)

internal class UpdateBundleException(message: String) : IOException(message)

internal fun updateHttpError(code: Int, body: String): String {
    val err = runCatching { JSONObject(body).opt("error") }.getOrNull()
    val errCode = when (err) {
        is JSONObject -> err.optString("code")
        is String -> err
        else -> ""
    }
    val errMessage = (err as? JSONObject)?.optString("message")?.takeIf { it.isNotBlank() }
    return when (errCode) {
        "BUNDLE_UNSIGNED" -> "电脑端热更包尚未签名（本地开发构建），请改用公网通道或重新构建带签名的热更包（HTTP $code）"
        "BUNDLE_NOT_READY" -> "电脑端尚未准备好热更包（HTTP $code）"
        "NOT_FOUND" -> "电脑端缺少热更清单或签名文件（HTTP $code）"
        else -> errMessage ?: "热更服务器返回 HTTP $code"
    }
}

// XML cannot match CIDRs. Keep platform cleartext disabled and connect only to
// validated literal LAN addresses. Android's legacy HTTP codec handles chunk framing.
internal fun lan(uri: URI, method: String, headers: Map<String, String>, body: File? = null, readTimeoutMs: Int = 30000): Reply {
    require(uri.scheme == "http" && privateIp(uri.host) && uri.path.startsWith("/api/v1/"))
    require(method in setOf("GET", "PUT", "POST", "DELETE"))
    require(uri.normalize() == uri && uri.path.split('/').none { it == ".." } && '\\' !in uri.path)
    val socket = Socket(Proxy.NO_PROXY)
    try {
        val address = InetAddress.getByAddress(uri.host.split('.').map { it.toInt().toByte() }.toByteArray())
        socket.connect(InetSocketAddress(address, if (uri.port < 0) 80 else uri.port), 5000)
        val conn = DefaultHttpClientConnection()
        conn.bind(socket, BasicHttpParams())
        socket.soTimeout = readTimeoutMs
        val path = uri.toASCIIString().substringAfter(uri.rawAuthority)
        val req = BasicHttpEntityEnclosingRequest(method, path)
        req.setHeader("Host", uri.rawAuthority)
        req.setHeader("Connection", "close")
        req.setHeader("Accept-Encoding", "identity")
        headers.forEach { (name, value) -> req.setHeader(name, value) }
        if (body != null) {
            req.entity = FileEntity(body, headers["content-type"] ?: "application/octet-stream")
            req.setHeader("Content-Length", body.length().toString())
        } else if (method == "POST" || method == "PUT") {
            req.setHeader("Content-Length", "0")
        }
        conn.sendRequestHeader(req)
        if (body != null) conn.sendRequestEntity(req)
        conn.flush()
        val res = conn.receiveResponseHeader()
        conn.receiveResponseEntity(res)
        val fields = res.allHeaders.associate { it.name.lowercase(Locale.ROOT) to it.value }
        val status = res.statusLine.statusCode
        val input = res.entity.content
        if (status >= 400) {
            // Probe only the first byte: a chunked response can also have an empty body.
            val stream = PushbackInputStream(input)
            val first = stream.read()
            if (first == -1) {
                socket.close()
                return failure("HTTP_$status", "电脑伴侣请求失败（HTTP $status）", status)
            }
            stream.unread(first)
            return Reply(status, fields, closing(stream) { socket.close() })
        }
        return Reply(status, fields, closing(input) { socket.close() })
    } catch (e: Exception) {
        socket.close()
        if (e is SocketTimeoutException) return failure("TIMEOUT", "电脑伴侣连接超时，请检查网络后重试")
        return failure("UNREACHABLE", "无法连接电脑伴侣，请确认同一局域网或 USB 转发已建立")
    }
}

internal fun failure(code: String, message: String, status: Int = 502): Reply {
    val bytes = JSONObject().put("error", JSONObject().put("code", code).put("message", message))
        .toString().toByteArray()
    return Reply(status, mapOf("content-type" to "application/json; charset=utf-8",
        "content-length" to bytes.size.toString()), bytes.inputStream())
}

internal class UpdateSource(url: String, json: String) {
    private val uri = endpoint(url).also { require(it.path.endsWith("/manifest.json")) }
    private val fields = headers(json)
    private fun readLimited(input: InputStream, limit: Int): String {
        val out = ByteArrayOutputStream()
        val buf = ByteArray(256)
        var total = 0
        while (total < limit) {
            val n = input.read(buf, 0, minOf(buf.size, limit - total))
            if (n < 0) break
            out.write(buf, 0, n)
            total += n
        }
        return out.toString("UTF-8")
    }
    private fun open(target: URI): InputStream {
        require(target.scheme == uri.scheme && target.rawAuthority == uri.rawAuthority)
        if (uri.scheme == "http") {
            val res = lan(target, "GET", fields)
            if (res.code != 200) {
                val body = runCatching { res.body.use { readLimited(it, 512) } }.getOrDefault("")
                res.body.close()
                throw UpdateBundleException(updateHttpError(res.code, body))
            }
            return res.body
        }
        val conn = target.toURL().openConnection() as HttpsURLConnection
        conn.connectTimeout = 5000
        conn.readTimeout = 15000
        conn.instanceFollowRedirects = false
        conn.useCaches = false
        fields.forEach { (k, v) -> conn.setRequestProperty(k, v) }
        try {
            val code = conn.responseCode
            if (code != 200) {
                val body = runCatching { conn.errorStream?.use { readLimited(it, 512) } ?: "" }.getOrDefault("")
                throw UpdateBundleException(updateHttpError(code, body))
            }
            return closing(conn.inputStream) { conn.disconnect() }
        } catch (e: Exception) {
            conn.disconnect()
            throw e
        }
    }

    private fun read(target: URI, limit: Int) = open(target).use { input ->
        val out = ByteArrayOutputStream()
        val buf = ByteArray(8192)
        while (true) {
            val n = input.read(buf)
            if (n < 0) break
            require(out.size() + n <= limit)
            out.write(buf, 0, n)
        }
        out.toByteArray()
    }

    private fun manifestAndSignature(): Pair<ByteArray, String> {
        val raw = read(uri, 4 * 1024 * 1024)
        val unsigned = BuildConfig.DEBUG && BuildConfig.ALLOW_UNSIGNED && BuildConfig.OTA_KEY.isEmpty()
        val sig = if (unsigned) "" else String(read(uri.resolve("manifest.sig"), 1024), StandardCharsets.US_ASCII)
        return raw to sig
    }

    private fun sourceName() = if (privateIp(uri.host)) "companion" else "public"

    private fun plan(u: HotUpdater): Plan {
        val (raw, sig) = manifestAndSignature()
        return u.plan(raw, sig)
    }
    fun check(u: HotUpdater) = plan(u).result(sourceName())
    /** 只校验清单签名并对比版本，不扫描本地文件，供后台更新提醒使用。 */
    fun checkStatus(u: HotUpdater): JSONObject {
        val (raw, sig) = manifestAndSignature()
        return u.status(raw, sig, sourceName())
    }
    fun apply(u: HotUpdater, base: String): JSONObject {
        val root = endpoint(base.trimEnd('/') + "/")
        require(root.query == null && root.scheme == uri.scheme && root.rawAuthority == uri.rawAuthority)
        return u.apply(plan(u)) { open(root.resolve(URI(null, null, it, null))) }
    }
}
