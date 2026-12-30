package com.learningos.android.v2

import org.junit.Assert.assertEquals
import org.junit.Test

class WebPermissionTest {
    private val video = "android.webkit.resource.VIDEO_CAPTURE"
    private val audio = "android.webkit.resource.AUDIO_CAPTURE"

    @Test fun onlyBundledOriginVideoCaptureIsGranted() {
        assertEquals(WebPermissionAction.GRANT, webPermissionAction(ORIGIN, arrayOf(video), true))
        assertEquals(WebPermissionAction.ASK_CAMERA, webPermissionAction("$ORIGIN/", arrayOf(video), false))
        assertEquals(WebPermissionAction.DENY, webPermissionAction("https://evil.example", arrayOf(video), true))
        assertEquals(WebPermissionAction.DENY, webPermissionAction(ORIGIN, arrayOf(audio), true))
        assertEquals(WebPermissionAction.DENY, webPermissionAction(ORIGIN, arrayOf(video, audio), true))
        assertEquals(WebPermissionAction.DENY, webPermissionAction(ORIGIN, emptyArray(), true))
        assertEquals(WebPermissionAction.DENY, webPermissionAction(null, arrayOf(video), true))
    }
}
