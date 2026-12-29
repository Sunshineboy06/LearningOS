package com.learningos.android.v2

import org.junit.Assert.assertEquals
import org.junit.Test

class FileChooserHelperTest {
    @Test fun mapsAcceptTokensToMimeTypes() {
        assertEquals(
            listOf(
                "application/pdf",
                "text/plain",
                "text/markdown",
                "text/html",
                "image/jpeg",
                "image/png",
                "video/mp4"
            ),
            chooserMimeTypes(listOf(".pdf", ".txt", ".md", ".markdown", ".html", ".htm", ".jpg", ".png", "unknown", "video/mp4"))
        )
        assertEquals(emptyList<String>(), chooserMimeTypes(listOf("*/*", ".pdf")))
        assertEquals(emptyList<String>(), chooserMimeTypes(emptyList()))
        assertEquals(emptyList<String>(), chooserMimeTypes(null))
        assertEquals(listOf("image/*", "application/pdf"), chooserMimeTypes(listOf("image/*", "application/pdf", "image/*")))
    }

    @Test fun collectsOnlyDistinctContentUris() {
        assertEquals(
            listOf("content://a/1", "content://a/2"),
            chooserSelectionUris(listOf("content://a/1", null, "file:///x", "content://a/2", "content://a/1"), null)
        )
        assertEquals(listOf("content://a/3"), chooserSelectionUris(emptyList(), "content://a/3"))
        val many = (0 until 30).map { "content://a/$it" }
        assertEquals(20, chooserSelectionUris(many, null).size)
    }

    @Test fun keepsSafeOriginalFileNames() {
        assertEquals("lecture.pdf", safePickerName("lecture.pdf", "application/pdf"))
        assertEquals("notes.html", safePickerName("notes.HTML", "text/html"))
        assertEquals("My Note.md", safePickerName("../evil/My Note.md", "text/plain"))
        assertEquals("document.html", safePickerName(null, "text/html"))
        assertEquals("document.html", safePickerName("...", "application/xhtml+xml"))
        assertEquals("bad_name_.bin", safePickerName("bad\u0000name*", null))
        assertEquals("document.bin", safePickerName("..", null))
        assertEquals("a".repeat(80) + ".html", safePickerName("a".repeat(200) + ".html", "text/html"))
    }
}
