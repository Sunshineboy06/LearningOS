package com.learningos.android.v2

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class ExternalLinkTest {
    @Test fun acceptsBrowserSchemes() {
        assertEquals("https://example.com/article", externalBrowserUrl("https://example.com/article"))
        assertEquals("http://192.168.1.5:5202/doc", externalBrowserUrl("http://192.168.1.5:5202/doc"))
        assertEquals("mailto:study@example.com", externalBrowserUrl("mailto:study@example.com"))
        assertEquals("https://example.com/a", externalBrowserUrl("  https://example.com/a  "))
    }

    @Test fun rejectsUnsafeLinks() {
        assertNull(externalBrowserUrl("javascript:alert(1)"))
        assertNull(externalBrowserUrl("data:text/html,<script>alert(1)</script>"))
        assertNull(externalBrowserUrl("file:///etc/passwd"))
        assertNull(externalBrowserUrl("content://com.example/x"))
        assertNull(externalBrowserUrl("https://user:pass@example.com/"))
        assertNull(externalBrowserUrl("https:///no-host"))
        assertNull(externalBrowserUrl("mailto:"))
        assertNull(externalBrowserUrl("https://example.com/line\nbreak"))
        assertNull(externalBrowserUrl(""))
        assertNull(externalBrowserUrl(null))
        assertNull(externalBrowserUrl("https://example.com/" + "a".repeat(2100)))
    }
}
