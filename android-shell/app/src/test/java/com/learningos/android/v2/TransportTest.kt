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

    @Test fun updateHttpErrorsAreHumanReadable() {
        assertTrue(updateHttpError(404, """{"ok":false,"error":"BUNDLE_UNSIGNED"}""").contains("尚未签名"))
        assertTrue(updateHttpError(404, """{"ok":false,"error":"BUNDLE_NOT_READY"}""").contains("尚未准备好"))
        assertTrue(updateHttpError(404, """{"ok":false,"error":"NOT_FOUND"}""").contains("缺少"))
        assertEquals("设备令牌无效", updateHttpError(401, """{"ok":false,"error":{"code":"UNAUTHORIZED","message":"设备令牌无效"}}"""))
        assertEquals("热更服务器返回 HTTP 500", updateHttpError(500, "oops"))
    }
}
