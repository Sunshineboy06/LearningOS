package com.learningos.android.v2

import java.io.File
import org.junit.Assert.*
import org.junit.Test

class Stage4Test {
    @Test fun startToggleAndRefocus() {
        val applied = mutableListOf<Boolean>()
        val mode = StatusBarMode { applied.add(it) }
        mode.set()
        mode.focusChanged(false)
        mode.focusChanged(true)
        mode.set(false)
        mode.focusChanged(false)
        mode.focusChanged(true)
        assertEquals(listOf(true, true, false, false), applied)
        val recreated = StatusBarMode { applied.add(it) }
        recreated.set(mode.enabled)
        assertFalse(recreated.enabled)
        recreated.set(true)
        recreated.focusChanged(true)
        assertEquals(listOf(false, true, true), applied.takeLast(3))
    }

    @Test fun bridgeAcceptsBoolean() {
        val method = NativeBridge::class.java.getMethod("setImmersiveMode", Boolean::class.javaPrimitiveType)
        assertEquals(Void.TYPE, method.returnType)
    }

    @Test fun englishSpeechAssets() {
        val root = File("src/main/assets/packs/tts-ljspeech/espeak-ng-data")
        for (name in listOf("en_dict", "phontab", "phonindex", "phondata", "intonations", "lang/gmw/en", "lang/gmw/en-US")) {
            assertTrue(name, File(root, name).length() > 0)
        }
        assertTrue(File(root, "lang/gmw/en-US").readText().contains("phonemes en-us"))
        assertEquals(listOf("en_dict"), root.list()!!.filter { it.endsWith("_dict") })
    }
}
