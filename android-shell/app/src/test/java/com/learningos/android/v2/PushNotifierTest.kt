package com.learningos.android.v2

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Test

class PushNotifierTest {
    @Test fun stripsControlCharactersAndClampsLength() {
        assertEquals("今日推送 3 篇", sanitizeNotificationText("  今日推送\n3 篇\u0007 ", 60, "Learning OS"))
        assertEquals("Learning OS", sanitizeNotificationText("   ", 60, "Learning OS"))
        assertEquals(12, sanitizeNotificationText("a".repeat(80), 12, "Learning OS").length)
    }

    @Test fun tagMapsToStableDistinctNotificationIds() {
        assertEquals(notificationIdFor("daily_push"), notificationIdFor(""))
        assertEquals(notificationIdFor("daily_push"), notificationIdFor("daily_push"))
        assertNotEquals(notificationIdFor("daily_push"), notificationIdFor("sync_done"))
    }
}
