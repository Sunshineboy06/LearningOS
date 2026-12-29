package com.learningos.android.v2

import org.junit.Assert.*
import org.junit.Test
import org.json.JSONObject
import java.io.File

class PiperTest {
    @Test fun voiceConfiguration() {
        val settings = JSONObject(File("src/main/assets/packs/tts-ljspeech/en_US-ljspeech-medium.onnx.json").readText())
        val female = Piper.config("packs/tts-ljspeech", "en_US-ljspeech-medium.onnx", "/dict", settings.getJSONObject("inference")).model.vits
        val male = Piper.config("/files/packs/tts-joe", "en_US-joe-medium.onnx", "/dict", JSONObject()).model.vits
        assertEquals("packs/tts-ljspeech/en_US-ljspeech-medium.onnx", female.model)
        assertEquals("/files/packs/tts-joe/tokens.txt", male.tokens)
        assertEquals("/dict", male.dataDir)
        assertEquals(0.667f, female.noiseScale)
        assertEquals(0.667f, male.noiseScale)
        assertEquals(0.333f, female.noiseScaleW)
        assertEquals(0.8f, male.noiseScaleW)
    }

    @Test fun reuseSwitchExpireAndFailure() {
        var expire: (() -> Unit)? = null
        val released = mutableListOf<String>()
        val cache = VoiceCache<String>({ delay, action ->
            assertEquals(180000L, delay)
            expire = action
            { expire = null }
        }, { released.add(it) })
        cache.use("ljspeech", { "female" }) { assertEquals("female", it) }
        cache.use("ljspeech", { error("reloaded") }) { assertEquals("female", it) }
        assertTrue(released.isEmpty())
        cache.use("joe", { "male" }) { assertEquals("male", it) }
        assertEquals(listOf("female"), released)
        expire!!()
        assertEquals(listOf("female", "male"), released)
        assertThrows(IllegalStateException::class.java) {
            cache.use("joe", { "retry" }) { error("synthesis") }
        }
        assertEquals("retry", released.last())
    }
}
