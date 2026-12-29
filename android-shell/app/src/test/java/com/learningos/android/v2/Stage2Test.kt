package com.learningos.android.v2

import org.junit.Assert.*
import org.junit.Test
import java.io.*
import java.util.zip.*
import java.nio.file.Files

class Stage2Test {
    @Test fun sessions() {
        assertEquals("lesson-5_3", sessionKey("lesson-5_3"))
        for (bad in listOf("", ".", "..", "../escape", "a/b", "a%2fb", "a\\b"))
            assertThrows(IllegalArgumentException::class.java) { sessionKey(bad) }
    }
    @Test fun pauseClock() {
        val clock = RecordingClock(100)
        clock.change(true, 1500)
        clock.change(true, 3000)
        assertEquals(1L, clock.seconds(5500))
        clock.change(false, 6500)
        clock.change(false, 7000)
        assertEquals(3L, clock.seconds(8100))
    }
    @Test fun rates() {
        assertEquals(24000, bitrate(24))
        assertEquals(16000, bitrate(16))
        assertThrows(IllegalArgumentException::class.java) { bitrate(128) }
    }
    @Test fun sharedTypes() {
        assertEquals("pdf", sharedExtension("%PDF-1.7".toByteArray()))
        assertEquals("jpg", sharedExtension(byteArrayOf(-1,-40,-1)))
        assertNull(sharedExtension("<svg onload=alert()>".toByteArray()))
        assertNull(sharedExtension(byteArrayOf()))

        val html = "<!DOCTYPE html><html><body>hi</body></html>".toByteArray()
        assertEquals("html", sharedDocumentExtension(html, "notes.html", "application/octet-stream"))
        assertEquals("html", sharedDocumentExtension(html, "page", "text/html"))
        assertEquals("html", sharedDocumentExtension("<html lang=\"zh\">正文</html>".toByteArray(), "a.htm", null))
        assertEquals("html", sharedDocumentExtension("\uFEFF  <!-- saved --><html></html>".toByteArray(Charsets.UTF_8), "x.html", null))
        assertNull(sharedDocumentExtension("plain text content".toByteArray(), "fake.html", "text/html"))
        assertNull(sharedDocumentExtension(html, "notes.txt", "text/plain"))
        assertNull(sharedDocumentExtension("<svg onload=alert()>".toByteArray(), "x.html", "text/html"))
        assertNull(sharedDocumentExtension(byteArrayOf(0, 1, 2), "x.html", "text/html"))
        assertNull(sharedDocumentExtension(byteArrayOf(), "x.html", "text/html"))
    }
    private fun archive(path: String) = ByteArrayOutputStream().apply {
        ZipOutputStream(this).use {
            it.putNextEntry(ZipEntry(path))
            it.write(ByteArray(32))
        }
    }.toByteArray().inputStream()

    @Test fun unpack() {
        val root = Files.createTempDirectory("pack").toFile()
        try {
            extractPack(archive("sub/file"), root, 32)
            assertEquals(32L, File(root,"sub/file").length())
            for (bad in listOf("../escape", "/root", "big", "sub/file")) {
                assertThrows(IllegalArgumentException::class.java) { extractPack(archive(bad), root, 31) }
            }
        } finally { root.deleteRecursively() }
    }
    @Test fun mediaTypes() {
        assertEquals("audio/ogg", mediaMime("ogg"))
        assertEquals("audio/mp4", mediaMime("m4a"))
        assertEquals("image/jpeg", mediaMime("jpg"))
        assertEquals("text/html", mediaMime("html"))
        assertNull(mediaMime("part"))
    }
    @Test fun missingModel() {
        val dir = Files.createTempDirectory("voice").toFile()
        try {
            File(dir, "joe.onnx").writeText("data")
            assertNull(voiceFiles(dir))
            File(dir, "tokens.txt").writeText("tokens")
            assertEquals("joe.onnx", voiceFiles(dir))
            File(dir, "other.onnx").writeText("data")
            assertNull(voiceFiles(dir))
        } finally { dir.deleteRecursively() }
    }
    @Test fun corruptDownload() {
        val out = ByteArrayOutputStream()
        assertThrows(IllegalArgumentException::class.java) {
            verifyDownload("data".byteInputStream(), out, 10, "0".repeat(64))
        }
        val digest = sha256("data".byteInputStream())
        assertThrows(IllegalArgumentException::class.java) {
            verifyDownload("data".byteInputStream(), out, 3, digest)
        }
        verifyDownload("data".byteInputStream(), out, 4, digest)
    }
    @Test fun traversalIndependentOfSize() {
        val root = Files.createTempDirectory("packs").toFile()
        try {
            for (path in listOf("../bad", "x/../../bad", "a\\b", "C:/bad", "x/%2e%2e/bad")) {
                assertThrows(IllegalArgumentException::class.java) { extractPack(archive(path), root, 1024) }
            }
        } finally { root.deleteRecursively() }
    }
    @Test fun cancelledOrLatePermissionCannotStartMic() {
        val gate = RecordingStart(100)
        assertTrue(gate.valid(13999))
        assertFalse(gate.valid(14100))
        val cancelled = RecordingStart(100)
        cancelled.cancel()
        assertFalse(cancelled.valid(101))
    }
}
