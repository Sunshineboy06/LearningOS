package com.learningos.android.v2

import org.junit.Assert.*
import org.junit.Test
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.InetAddress
import kotlin.concurrent.thread

class CompanionDiscoveryTest {
    private val beacon = """{"v":1,"type":"learningos-companion","serverId":"lo_abc123","serverName":"宿舍电脑","port":5202}"""

    @Test fun parsesValidBeacon() {
        val advert = CompanionDiscovery.parseBeacon(beacon, "192.168.1.8")
        assertNotNull(advert)
        assertEquals("lo_abc123", advert!!.serverId)
        assertEquals("宿舍电脑", advert.serverName)
        assertEquals("http://192.168.1.8:5202", advert.url())
    }

    @Test fun rejectsMalformedOrUnsafeBeacons() {
        assertNull(CompanionDiscovery.parseBeacon("{not json", "192.168.1.8"))
        assertNull(CompanionDiscovery.parseBeacon(beacon.replace("\"v\":1", "\"v\":2"), "192.168.1.8"))
        assertNull(CompanionDiscovery.parseBeacon(beacon.replace("learningos-companion", "other"), "192.168.1.8"))
        assertNull(CompanionDiscovery.parseBeacon(beacon.replace("5202", "70000"), "192.168.1.8"))
        assertNull(CompanionDiscovery.parseBeacon(beacon.replace("lo_abc123", "bad id!"), "192.168.1.8"))
        assertNull(CompanionDiscovery.parseBeacon(beacon, "8.8.8.8"))
        assertNull(CompanionDiscovery.parseBeacon(beacon, "evil.example"))
        assertNull(CompanionDiscovery.parseBeacon(beacon, "192.168.1.8:5202"))
    }

    @Test fun truncatesServerNameAndKeepsPrivateAddressFamilies() {
        val longName = beacon.replace("宿舍电脑", "长".repeat(200))
        assertEquals(80, CompanionDiscovery.parseBeacon(longName, "10.0.0.5")!!.serverName.length)
        assertTrue(CompanionDiscovery.isPrivateAddress("192.168.137.1"))
        assertTrue(CompanionDiscovery.isPrivateAddress("100.64.3.4"))
        assertTrue(CompanionDiscovery.isPrivateAddress("172.20.10.2"))
        assertFalse(CompanionDiscovery.isPrivateAddress("172.32.0.1"))
        assertFalse(CompanionDiscovery.isPrivateAddress("1.1.1.1"))
    }

    @Test fun discoversBeaconOverLoopbackUdp() {
        val probe = DatagramSocket(0)
        val port = probe.localPort
        probe.close()
        val sender = thread(start = true) {
            Thread.sleep(150)
            DatagramSocket().use { socket ->
                val bytes = beacon.toByteArray(Charsets.UTF_8)
                socket.send(DatagramPacket(bytes, bytes.size, InetAddress.getByName("127.0.0.1"), port))
            }
        }
        val found = CompanionDiscovery.discover(1500, port)
        sender.join(2000)
        assertEquals(1, found.size)
        assertEquals("lo_abc123", found[0].serverId)
        assertEquals("http://127.0.0.1:5202", found[0].url())
    }
}
