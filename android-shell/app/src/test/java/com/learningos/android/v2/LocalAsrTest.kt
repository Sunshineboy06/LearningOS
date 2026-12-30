package com.learningos.android.v2

import android.media.AudioFormat
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.nio.file.Files

class LocalAsrTest {
    @Test fun parsesPcm16AndResamplesToSixteenKilohertz() {
        // 2 frames stereo at 32kHz: (0.5, 0.5) and (-0.5, -0.5)
        val bytes = byteArrayOf(
            0x00, 0x40, 0x00, 0x40,
            0x00, 0xC0.toByte(), 0x00, 0xC0.toByte()
        )
        val mono = pcmToMono(bytes, AudioFormat.ENCODING_PCM_16BIT, 2)
        assertArrayEquals(floatArrayOf(0.5f, -0.5f), mono, 0.001f)
        val down = resampleLinear(floatArrayOf(0f, 1f, 1f, 1f), 32000, 16000)
        assertEquals(2, down.size)
        assertEquals(0f, down[0], 0.01f)
        assertEquals(1f, down[1], 0.01f)
    }

    @Test fun detectsLocalEnginePackOnlyWhenModelAndTokensExist() {
        val root = Files.createTempDirectory("asr-pack").toFile()
        try {
            assertNull(localAsrModelFile(root))
            val dir = File(root, "packs/sensevoice-small-int8").apply { mkdirs() }
            File(dir, "model.int8.onnx").writeBytes(ByteArray(8))
            assertNull(localAsrModelFile(root))
            File(dir, "tokens.txt").writeText("a 1\n")
            assertNotNull(localAsrModelFile(root))
        } finally {
            root.deleteRecursively()
        }
    }

    @Test fun resolvesRecordingFileInsideSessionDirectoryOnly() {
        val root = Files.createTempDirectory("asr-rec").toFile()
        try {
            val dir = File(root, "recordings/lesson-live-1").apply { mkdirs() }
            val file = File(dir, "0000-a.ogg").apply { writeBytes(ByteArray(4)) }
            assertEquals(file.canonicalFile, localAsrRecordingFile(root, "lesson-live-1", "0000-a.ogg").canonicalFile)
            assertTrue(runCatching { localAsrRecordingFile(root, "../x", "0000-a.ogg") }.isFailure)
            assertTrue(runCatching { localAsrRecordingFile(root, "lesson-live-1", "../0000-a.ogg") }.isFailure)
            assertTrue(runCatching { localAsrRecordingFile(root, "lesson-live-1", "missing.ogg") }.isFailure)
        } finally {
            root.deleteRecursively()
        }
    }

    @Test fun normalizesSenseVoiceLanguage() {
        assertEquals("zh", localAsrLanguage("ZH"))
        assertEquals("en", localAsrLanguage(" en "))
        assertEquals("auto", localAsrLanguage("fr"))
        assertEquals("auto", localAsrLanguage(""))
    }
}
