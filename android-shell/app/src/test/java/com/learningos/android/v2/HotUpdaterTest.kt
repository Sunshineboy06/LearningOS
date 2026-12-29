package com.learningos.android.v2

import org.junit.*
import org.junit.Assert.*
import org.junit.rules.TemporaryFolder
import org.json.*
import java.security.*
import java.util.Base64

class HotUpdaterTest {
    @get:Rule val tmp = TemporaryFolder()
    private val pair = KeyPairGenerator.getInstance("Ed25519").generateKeyPair()
    private val files = mutableMapOf("index.html" to "hello", "app.js" to "one")
    private val fetched = mutableListOf<String>()
    private var version = 1
    private fun updater() = HotUpdater(tmp.root, 1, pair.public.encoded.takeLast(32).toByteArray(), false) {
        if (it == "index.html") "hello".byteInputStream() else null
    }
    private fun plan(u: HotUpdater, tamper: Boolean = false): Plan {
        val entries = JSONArray()
        for ((path, text) in files) entries.put(JSONObject().put("path", path)
            .put("size", text.length).put("sha256", sha256(text.byteInputStream())))
        val raw = JSONObject().put("schemaVersion", 1).put("bundleVersion", "v$version")
            .put("builtAt", version).put("minShellVersionCode", 1).put("files", entries).toString().toByteArray()
        val sig = Signature.getInstance("Ed25519").run { initSign(pair.private); update(raw); sign() }
        if (tamper) sig[0] = sig[0].inc()
        return u.plan(raw, Base64.getEncoder().encodeToString(sig))
    }
    private fun install(u: HotUpdater) = u.apply(plan(u)) {
        fetched.add(it)
        files.getValue(it).byteInputStream()
    }

    @Test fun reuseAndPromote() {
        val u = updater()
        install(u)
        assertEquals(listOf("app.js"), fetched)
        assertEquals("builtin", u.active)
        assertEquals("slot-a", u.boot())
        u.arm(0)
        u.readyAt(1)
        version++
        files["app.js"] = "two"
        fetched.clear()
        assertEquals(3L, plan(u).diffBytes)
        install(u)
        assertEquals(listOf("app.js"), fetched)
        assertEquals("slot-b", u.boot())
        u.arm(0)
        u.readyAt(1)
        assertEquals("slot-b", updater().boot())
    }

    @Test fun unchangedLargeAssetIsCopiedFromStableSlot() {
        files["assets/data.bin"] = "x".repeat(700000)
        val u = updater()
        install(u)
        u.boot()
        u.arm(0)
        u.readyAt(1)
        version++
        files["app.js"] = "y".repeat(48000)
        fetched.clear()
        val report = install(u)
        assertEquals(48000L, report.getLong("downloadedBytes"))
        assertEquals(2, report.getInt("reusedFiles"))
        assertEquals(listOf("app.js"), fetched)
        assertEquals(files["assets/data.bin"], tmp.root.resolve("slot-b/assets/data.bin").readText())
    }

    @Test fun interruptedReplacementDoesNotPublishPartialSlot() {
        val u = updater()
        install(u)
        version++
        files["app.js"] = "different"
        assertThrows(java.io.IOException::class.java) {
            u.apply(plan(u)) { throw java.io.IOException() }
        }
        assertEquals("builtin", updater().boot())
    }

    @Test fun invalidSignature() {
        assertThrows(IllegalArgumentException::class.java) { plan(updater(), true) }
    }

    @Test fun watchdogAndLateReady() {
        val u = updater()
        install(u)
        u.boot()
        u.arm(0)
        u.readyAt(1)
        version++
        install(u)
        u.boot()
        assertEquals(5000L, HotUpdater.WATCHDOG_MS)
        u.failTrial()
        assertFalse(u.readyAt(1))
        assertEquals("slot-a", updater().boot())
    }

    @Test fun killedDuringTrial() {
        val u = updater()
        install(u)
        u.boot()
        assertEquals("builtin", updater().boot())
    }

    @Test fun corruptDownload() {
        val u = updater()
        assertThrows(IllegalArgumentException::class.java) { u.apply(plan(u)) { "bad".byteInputStream() } }
        assertEquals("builtin", updater().boot())
    }

    @Test fun deadlineIsExclusive() {
        val u = updater()
        install(u)
        u.boot()
        u.arm(100)
        assertFalse(u.readyAt(5100))
        assertEquals("builtin", updater().boot())
        install(u)
        u.boot()
        u.arm(100)
        assertTrue(u.readyAt(5099))
        assertEquals("slot-a", updater().boot())
    }

    @Test fun missingKeyFailsClosed() {
        val u = HotUpdater(tmp.root, 1, byteArrayOf(), false) { null }
        assertThrows(IllegalArgumentException::class.java) { plan(u) }
    }

    @Test fun explicitDebugBypassStillChecksHashes() {
        val u = HotUpdater(tmp.root, 1, byteArrayOf(), true) { null }
        val p = plan(u, true)
        assertThrows(IllegalArgumentException::class.java) { u.apply(p) { "bad".byteInputStream() } }
        assertEquals("builtin", updater().boot())
    }

    @Test fun tooOldShell() {
        val u = HotUpdater(tmp.root, 0, pair.public.encoded.takeLast(32).toByteArray(), false) { null }
        assertTrue(plan(u).result("public").getBoolean("requiresShellUpgrade"))
        assertThrows(IllegalArgumentException::class.java) { install(u) }
        assertTrue(fetched.isEmpty())
    }

    @Test fun traversal() {
        files["../bad"] = "escape"
        assertThrows(IllegalArgumentException::class.java) { plan(updater()) }
    }

    @Test fun statusOnlyVerifiesSignatureAndComparesVersions() {
        val u = updater()
        val raw = JSONObject().put("schemaVersion", 1).put("bundleVersion", "v2")
            .put("builtAt", version + 1).put("minShellVersionCode", 2).put("notes", "修复滚动")
            .toString().toByteArray()
        val sig = Signature.getInstance("Ed25519").run { initSign(pair.private); update(raw); sign() }
        val status = u.status(raw, Base64.getEncoder().encodeToString(sig), "public")
        assertEquals("builtin", status.getString("currentBundleVersion"))
        assertEquals("v2", status.getString("latestBundleVersion"))
        assertTrue(status.getBoolean("hasUpdate"))
        assertTrue(status.getBoolean("requiresShellUpgrade"))
        assertEquals(2, status.getInt("minShellVersionCode"))
        assertEquals("修复滚动", status.getString("notes"))
        assertEquals("public", status.getString("source"))
        sig[0] = sig[0].inc()
        assertThrows(IllegalArgumentException::class.java) {
            u.status(raw, Base64.getEncoder().encodeToString(sig), "public")
        }
    }
}
