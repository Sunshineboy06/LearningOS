package com.learningos.android.v2

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.nio.file.Files

class LessonAssetsTest {
    @Test fun recordingClockCountsMillisWithoutPause() {
        val clock = RecordingClock(1000)
        assertEquals(0L, clock.millis(1000))
        clock.change(true, 2500)
        assertEquals(1500L, clock.millis(9000))
        clock.change(false, 10000)
        assertEquals(4500L, clock.millis(13000))
    }

    @Test fun segmentFileNamesSortInRecordingOrder() {
        val first = segmentFileName(0, "uuid-a", "ogg")
        val second = segmentFileName(1, "uuid-b", "ogg")
        val tenth = segmentFileName(10, "uuid-c", "m4a")
        assertEquals("0000-uuid-a.ogg", first)
        assertEquals("0001-uuid-b.ogg", second)
        assertEquals("0010-uuid-c.m4a", tenth)
        assertTrue(listOf(tenth, second, first).sorted().last() == tenth)
    }

    @Test fun oggOpusDurationParsedFromTailPage() {
        fun page(headerType: Int, granule: Long, payload: ByteArray): ByteArray {
            val out = ArrayList<Byte>(27 + 1 + payload.size)
            out.addAll("OggS".toByteArray(Charsets.ISO_8859_1).toList())
            out.add(0)
            out.add(headerType.toByte())
            for (i in 0 until 8) out.add(((granule shr (8 * i)) and 0xFF).toByte())
            repeat(4) { out.add(0) }
            repeat(4) { out.add(0) }
            repeat(4) { out.add(0) }
            out.add(1)
            out.add(payload.size.toByte())
            out.addAll(payload.toList())
            return out.toByteArray()
        }
        val root = Files.createTempDirectory("ogg").toFile()
        try {
            val file = File(root, "0000-opus.ogg")
            val head = page(2, 0, "OpusHead".toByteArray(Charsets.ISO_8859_1) + ByteArray(11))
            val tail = page(4, 111360, byteArrayOf(1, 2, 3))
            file.writeBytes(head + tail)
            assertEquals(2320L, oggOpusDurationMs(file))

            val notOpus = File(root, "0001-vorbis.ogg")
            notOpus.writeBytes(page(2, 0, "vorbis".toByteArray()) + page(4, 48000, byteArrayOf(1)))
            assertEquals(null, oggOpusDurationMs(notOpus))
        } finally {
            root.deleteRecursively()
        }
    }

    @Test fun scanClassAssetsGroupsRecordingsAndPhotosBySession() {
        val root = Files.createTempDirectory("assets").toFile()
        try {
            val recA = File(root, "recordings/lesson-space-a-live-1700000000000").apply { mkdirs() }
            File(recA, "0001-seg.ogg").writeBytes(ByteArray(120))
            File(recA, "0000-seg.ogg").writeBytes(ByteArray(80))
            File(recA, "ignore.part").writeBytes(ByteArray(10))
            val capA = File(root, "captures/lesson-space-a-live-1700000000000").apply { mkdirs() }
            File(capA, "board.jpg").writeBytes(ByteArray(64))
            val recB = File(root, "recordings/lesson-space-a-demo-lesson-2-1700000100000").apply { mkdirs() }
            File(recB, "0000-only.ogg").writeBytes(ByteArray(32))
            File(root, "recordings/bad name").mkdirs()
            File(root, "recordings/..bad/0000-x.ogg").apply { parentFile?.mkdirs(); writeBytes(ByteArray(8)) }

            val sessions = scanClassAssets(root, "https://appassets.learningos.local")
            assertEquals(3, sessions.length())
            val live = (0 until sessions.length())
                .map { sessions.getJSONObject(it) }
                .first { it.getString("sessionId") == "lesson-space-a-live-1700000000000" }
            val recs = live.getJSONArray("recordings")
            assertEquals(2, recs.length())
            assertEquals("0000-seg.ogg", recs.getJSONObject(0).getString("fileName"))
            assertEquals(
                "https://appassets.learningos.local/recordings/lesson-space-a-live-1700000000000/0000-seg.ogg",
                recs.getJSONObject(0).getString("url")
            )
            assertEquals("0001-seg.ogg", recs.getJSONObject(1).getString("fileName"))
            assertEquals(1, live.getJSONArray("photos").length())
            assertEquals(
                "https://appassets.learningos.local/captures/lesson-space-a-live-1700000000000/board.jpg",
                live.getJSONArray("photos").getJSONObject(0).getString("url")
            )
        } finally {
            root.deleteRecursively()
        }
    }
}
