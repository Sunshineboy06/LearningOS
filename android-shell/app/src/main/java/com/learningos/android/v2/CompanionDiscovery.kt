package com.learningos.android.v2

import org.json.JSONObject
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.InetSocketAddress
import java.net.SocketTimeoutException
import java.util.concurrent.TimeUnit

// Listens for desktop companion UDP broadcasts so the phone can list nearby PCs without
// typing an address. Beacons are untrusted: only strict private IPv4 sources and the fixed
// beacon schema are accepted.
object CompanionDiscovery {
    const val PORT = 53421
    private const val BEACON_TYPE = "learningos-companion"
    private const val NAME_MAX = 80
    private val SERVER_ID = Regex("^[A-Za-z0-9_.-]{1,64}$")

    data class Advert(val serverId: String, val serverName: String, val address: String, val port: Int) {
        fun url(): String = "http://$address:$port"
    }

    fun isPrivateAddress(address: String): Boolean {
        val parts = address.split('.').map { it.toIntOrNull() ?: return false }
        if (parts.size != 4 || parts.any { it !in 0..255 }) return false
        val a = parts[0]
        val b = parts[1]
        return a == 10 || a == 127 || (a == 192 && b == 168) ||
            (a == 172 && b in 16..31) || (a == 100 && b in 64..127)
    }

    fun parseBeacon(raw: String, address: String): Advert? {
        val obj = runCatching { JSONObject(raw) }.getOrNull() ?: return null
        if (obj.optInt("v", 0) != 1 || obj.optString("type") != BEACON_TYPE) return null
        val serverId = obj.optString("serverId").trim()
        if (!SERVER_ID.matches(serverId)) return null
        val port = obj.optInt("port", 0)
        if (port !in 1..65535) return null
        if (!isPrivateAddress(address)) return null
        val name = obj.optString("serverName").trim().take(NAME_MAX).ifEmpty { "Learning OS 电脑端" }
        return Advert(serverId, name, address, port)
    }

    fun discover(timeoutMs: Int, port: Int = PORT): List<Advert> {
        val waitMs = timeoutMs.coerceIn(300, 10_000)
        val deadline = System.nanoTime() + TimeUnit.MILLISECONDS.toNanos(waitMs.toLong())
        val found = LinkedHashMap<String, Advert>()
        runCatching {
            DatagramSocket(null).use { socket ->
                socket.reuseAddress = true
                socket.broadcast = true
                socket.bind(InetSocketAddress(port))
                val buffer = ByteArray(2048)
                while (System.nanoTime() < deadline) {
                    val remainingMs = TimeUnit.NANOSECONDS.toMillis(deadline - System.nanoTime())
                    if (remainingMs <= 0) break
                    socket.soTimeout = remainingMs.coerceAtMost(400L).toInt().coerceAtLeast(1)
                    val packet = DatagramPacket(buffer, buffer.size)
                    try {
                        socket.receive(packet)
                    } catch (_: SocketTimeoutException) {
                        continue
                    }
                    val host = packet.address?.hostAddress
                    if (host == null) continue
                    val raw = String(packet.data, packet.offset, packet.length, Charsets.UTF_8)
                    val advert = parseBeacon(raw, host) ?: continue
                    found[advert.serverId] = advert
                }
            }
        }
        return found.values.toList()
    }
}
