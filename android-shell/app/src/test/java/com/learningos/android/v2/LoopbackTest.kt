package com.learningos.android.v2

import java.net.*
import java.util.Base64
import java.util.concurrent.FutureTask
import kotlin.concurrent.thread
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class LoopbackTest {
    @get:Rule val cache = TemporaryFolder()
    private fun listener() = ServerSocket(0, 1, InetAddress.getByName("127.0.0.1"))

    private fun exchange(method: String, path: String, status: Int, response: ByteArray,
                         body: ByteArray = byteArrayOf(), fields: Map<String,String> = emptyMap(),
                         chunked: Boolean = false) {
        listener().use { server ->
            val checkRequest = FutureTask {
                server.accept().use { socket ->
                    socket.soTimeout = 5000
                    val input = socket.getInputStream().buffered()
                    fun line() = buildString {
                        while (true) {
                            val b = input.read()
                            check(b >= 0)
                            if (b == 10) break
                            if (b != 13) append(b.toChar())
                        }
                    }
                    assertEquals("$method /api/v1/$path HTTP/1.1", line())
                    val headers = generateSequence { line().ifEmpty { null } }.associate {
                        it.substringBefore(':').lowercase() to it.substringAfter(':').trim()
                    }
                    fields.forEach { (k,v) -> assertEquals(v, headers[k.lowercase()]) }
                    assertEquals(body.size, headers["content-length"]?.toInt() ?: 0)
                    assertArrayEquals(body, input.readNBytes(body.size))
                    val type = if (status == 206) "application/octet-stream\r\nContent-Range: bytes 0-1023/4096" else "application/json"
                    val out = socket.getOutputStream()
                    val size = response.size
                    val framing = if (chunked) "Transfer-Encoding: chunked" else "Content-Length: $size"
                    out.write("HTTP/1.1 $status Test\r\nContent-Type: $type\r\n$framing\r\n\r\n".toByteArray())
                    if (chunked && size > 0) out.write((size.toString(16) + "\r\n").toByteArray())
                    out.write(response)
                    if (chunked && size > 0) out.write("\r\n".toByteArray())
                    if (chunked) out.write("0\r\n\r\n".toByteArray())
                }
            }
            thread(isDaemon = true) { checkRequest.run() }
            val bridge = CompanionFetch(cache.root)
            val port = server.localPort
            val id = bridge.prepare("http://127.0.0.1:$port/api/v1/$path", method, JSONObject(fields).toString())
            assertTrue(id.isNotEmpty())
            for (i in body.indices step 24576) {
                assertTrue(bridge.chunk(id, Base64.getEncoder().encodeToString(body.copyOfRange(i, minOf(i+24576,body.size)))))
            }
            val reply = bridge.consume(id)!!
            checkRequest.get()
            assertEquals(status, reply.code)
            if (status == 206) assertEquals("bytes 0-1023/4096", reply.headers["content-range"])
            val bytes = reply.body.use { it.readBytes() }
            if (response.isEmpty() && status >= 400)
                assertEquals("HTTP_$status", JSONObject(String(bytes)).getJSONObject("error").getString("code"))
            else assertArrayEquals(response, bytes)
            assertNull(bridge.consume(id))
            assertTrue(cache.root.list()!!.isEmpty())
        }
    }

    private val auth = mapOf("Authorization" to "Bearer lo_dev_demo", "X-LO-Device-Id" to "phone")
    @Test fun pairAndPing() {
        exchange("POST", "companion/pair/complete", 200, """{"deviceToken":"lo_dev_demo"}""".toByteArray(),
            """{"pin":"123456"}""".toByteArray(), mapOf("Content-Type" to "application/json"))
        exchange("GET", "companion/ping", 200, """{"ok":true}""".toByteArray(), fields = auth)
    }
    @Test fun range() = exchange("GET","objects/sample",206,ByteArray(1024){it.toByte()},fields = auth + ("Range" to "bytes=0-1023"))
    @Test fun upload() = exchange("PUT","objects/sample",200,"{}".toByteArray(),ByteArray(2097169){it.toByte()},auth)
    @Test fun errors() {
        for (code in listOf(400,401,403,500,503))
            exchange("GET","companion/ping",code,"""{"error":{"message":"错误 $code"}}""".toByteArray())
    }
    @Test fun chunkedErrors() {
        exchange("GET", "companion/ping", 401, """{"error":{"message":"请重新配对"}}""".toByteArray(), chunked = true)
        exchange("GET", "companion/ping", 500, byteArrayOf(), chunked = true)
    }
    @Test fun unavailable() {
        val socket = listener()
        val port = socket.localPort
        val url = "http://127.0.0.1:$port/api/v1/companion/ping"
        socket.use {
            for (expected in listOf("TIMEOUT","UNREACHABLE")) {
                val reply = lan(endpoint(url),"GET",emptyMap(), readTimeoutMs = 150)
                assertEquals(502, reply.code)
                val error = JSONObject(reply.body.bufferedReader().use { it.readText() }).getJSONObject("error")
                assertEquals(expected,error.getString("code"))
                assertTrue(error.getString("message").contains("电脑伴侣"))
                socket.close()
            }
        }
    }
}
