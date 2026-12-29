package com.learningos.android.v2

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class UpdatePushTest {
    @Test fun noNoticeWhenUpToDateOrFailed() {
        assertNull(updatePushNotification(JSONObject().put("hasUpdate", false).put("requiresShellUpgrade", false)))
        assertNull(updatePushNotification(JSONObject().put("hasUpdate", false).put("requiresShellUpgrade", false).put("error", "x")))
        assertNull(updatePushNotification(JSONObject()))
    }

    @Test fun bundleNoticePrefersNotesAndFallsBackToVersion() {
        val withNotes = updatePushNotification(
            JSONObject().put("hasUpdate", true).put("requiresShellUpgrade", false)
                .put("latestBundleVersion", "319.1.5-m.20261230.2").put("notes", "修复\n阅读滚动")
        )
        assertNotNull(withNotes)
        assertEquals("发现应用新版本", withNotes!!.title)
        assertTrue(withNotes.body.contains("修复 阅读滚动"))
        assertTrue(withNotes.body.contains("点开前往设置更新"))

        val noNotes = updatePushNotification(
            JSONObject().put("hasUpdate", true).put("latestBundleVersion", "v2").put("notes", "")
        )!!
        assertTrue(noNotes.body.contains("v2"))
        assertEquals("发现应用新版本", noNotes.title)
    }

    @Test fun shellUpgradeNoticeAndKeyDifferFromBundleNotice() {
        val shell = updatePushNotification(
            JSONObject().put("hasUpdate", true).put("requiresShellUpgrade", true)
                .put("latestBundleVersion", "v3").put("minShellVersionCode", 5)
        )!!
        assertEquals("需要更新 Learning OS", shell.title)
        assertTrue(shell.body.contains("最低版本 5"))
        assertTrue(shell.body.contains("点开前往设置查看"))

        val bundle = updatePushNotification(
            JSONObject().put("hasUpdate", true).put("requiresShellUpgrade", false)
                .put("latestBundleVersion", "v3").put("minShellVersionCode", 5)
        )!!
        assertNotEquals(shell.key, bundle.key)
    }

    @Test fun notificationKeyChangesWithLatestVersion() {
        val first = updatePushNotification(
            JSONObject().put("hasUpdate", true).put("latestBundleVersion", "v3")
        )!!
        val second = updatePushNotification(
            JSONObject().put("hasUpdate", true).put("latestBundleVersion", "v4")
        )!!
        assertNotEquals(first.key, second.key)
    }
}
