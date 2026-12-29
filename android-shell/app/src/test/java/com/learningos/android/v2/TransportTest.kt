package com.learningos.android.v2

import org.junit.Assert.*
import org.junit.Test

class TransportTest {
    @Test fun privateOnly() {
        listOf("127.0.0.1", "192.168.1.2", "172.16.0.9", "172.31.255.1", "10.0.0.1").forEach {
            assertEquals(it, endpoint("http://$it:5200/api/v1/").host)
        }
        listOf("172.32.1.1", "192.169.1.1", "10.0.0.1.example.com", "127.0.0.1@8.8.8.8", "010.0.0.1", "0.0.0.0").forEach {
            assertThrows(IllegalArgumentException::class.java) { endpoint("http://$it/") }
        }
    }
}
