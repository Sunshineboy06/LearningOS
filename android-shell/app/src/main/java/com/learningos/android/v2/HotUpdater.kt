package com.learningos.android.v2

import org.bouncycastle.math.ec.rfc8032.Ed25519
import org.json.JSONObject
import java.io.*
import java.nio.file.Files
import java.nio.file.StandardCopyOption.*
import java.security.MessageDigest
import java.util.Base64

internal fun sha256(input: InputStream, output: OutputStream? = null, limit: Long = Long.MAX_VALUE): String {
    val digest = MessageDigest.getInstance("SHA-256")
    val buffer = ByteArray(32768)
    var total = 0L
    while (true) {
        val n = input.read(buffer)
        if (n < 0) break
        total += n
        require(total <= limit)
        digest.update(buffer, 0, n)
        output?.write(buffer, 0, n)
    }
    return digest.digest().joinToString("") { "%02x".format(it) }
}

internal fun safePath(path: String) = path.isNotEmpty() &&
    path.none { it.isISOControl() || it in "\\:%?#" } &&
    path.split('/').none { it.isBlank() || it == "." || it == ".." }

internal data class Entry(val path: String, val size: Long, val hash: String, val reuse: (() -> InputStream)?)
internal class Plan(val manifest: JSONObject, val entries: List<Entry>, val current: String, val shell: Int) {
    val version = manifest.getString("bundleVersion")
    val minShell = manifest.getInt("minShellVersionCode")
    val diff = entries.filter { it.reuse == null }
    val diffBytes = diff.sumOf { it.size }
    fun result(source: String) = JSONObject()
        .put("currentBundleVersion", current).put("latestBundleVersion", version)
        .put("hasUpdate", current != version).put("requiresShellUpgrade", shell < minShell)
        .put("minShellVersionCode", minShell).put("source", source)
        .put("notes", manifest.opt("notes")).put("diffFileCount", diff.size).put("diffBytes", diffBytes)
}

// Only the inactive directory is writable. The atomic state replacement publishes it last.
internal class HotUpdater(
    private val root: File, private val shell: Int, private val key: ByteArray,
    private val allowUnsigned: Boolean, private val asset: (String) -> InputStream?
) {
    companion object { const val WATCHDOG_MS = 5000L }
    private val state = File(root, "state.json")
    private val slots = setOf("slot-a", "slot-b")
    private val saved = runCatching { JSONObject(state.readText()) }.getOrNull()
    private fun valid(name: String?) = name in slots && File(root, "$name/index.html").isFile
    @Volatile var active = saved?.optString("activeSlot")?.takeIf(::valid) ?: "builtin"
        private set
    private var pending = saved?.optString("pendingSlot")?.takeIf { it != active && valid(it) }
    @Volatile var trial: String? = null
        private set
    private val builtin by lazy {
        runCatching { asset("manifest.json")?.bufferedReader()?.use { JSONObject(it.readText()) } }.getOrNull()
    }
    fun metadata(slot: String) = if (slot == "builtin") builtin else
        runCatching { JSONObject(File(root, "$slot/manifest.json").readText()) }.getOrNull()
    fun version(slot: String) = metadata(slot)?.optString("bundleVersion") ?: "builtin"

    private fun commit(stable: String, next: String? = null, testing: String? = null) {
        val bytes = JSONObject().put("activeSlot", stable).put("pendingSlot", next)
            .put("trialSlot", testing).toString().toByteArray()
        root.mkdirs()
        val tmp = File(root, "state.tmp")
        tmp.outputStream().use { it.write(bytes); it.fd.sync() }
        Files.move(tmp.toPath(), state.toPath(), ATOMIC_MOVE, REPLACE_EXISTING)
        active = stable
        pending = next
        trial = testing
    }

    // A previous process's trialSlot is deliberately never resumed.
    @Synchronized fun boot(): String {
        deadline = 0L
        commit(active, testing = pending)
        return trial ?: active
    }
    private var deadline = 0L
    @Synchronized fun arm(now: Long): Long {
        check(trial != null)
        deadline = now + WATCHDOG_MS
        return deadline
    }
    @Synchronized fun readyAt(now: Long): Boolean {
        val slot = trial ?: return false
        if (now >= deadline) {
            failTrial()
            return false
        }
        commit(slot)
        return true
    }
    @Synchronized fun failTrial() { if (trial != null) commit(active) }
    @Synchronized fun reset() = commit("builtin")

    private fun verify(raw: ByteArray, signature: String): JSONObject {
        if (key.isEmpty()) {
            require(allowUnsigned) { "未配置更新公钥" }
        } else {
            val sig = Base64.getDecoder().decode(signature.trim())
            require(key.size == 32 && sig.size == 64 && Ed25519.validatePublicKeyFull(key, 0) &&
                Ed25519.verify(sig, 0, key, 0, raw, 0, raw.size)) { "更新签名无效" }
        }
        val m = JSONObject(String(raw, Charsets.UTF_8))
        require(m.getInt("schemaVersion") == 1 && m.getString("bundleVersion").isNotBlank())
        require(m.getInt("minShellVersionCode") > 0)
        require(m.getLong("builtAt") >= (metadata(active)?.optLong("builtAt") ?: 0L))
        return m
    }

    /** 后台检查用：只验签与版本对比，不扫描或哈希本地文件。 */
    @Synchronized fun status(raw: ByteArray, signature: String, source: String): JSONObject {
        val m = verify(raw, signature)
        val latest = m.getString("bundleVersion")
        val minShell = m.getInt("minShellVersionCode")
        val current = version(active)
        return JSONObject()
            .put("currentBundleVersion", current).put("latestBundleVersion", latest)
            .put("hasUpdate", current != latest).put("requiresShellUpgrade", shell < minShell)
            .put("minShellVersionCode", minShell).put("source", source)
            .put("notes", m.optString("notes"))
    }

    @Synchronized fun plan(raw: ByteArray, signature: String): Plan {
        require(trial == null)
        val m = verify(raw, signature)
        val files = m.getJSONArray("files")
        val seen = mutableSetOf<String>()
        val stable = active
        val entries = List(files.length()) { i ->
            val item = files.getJSONObject(i)
            val path = item.getString("path")
            val size = item.getLong("size")
            val hash = item.getString("sha256")
            require(safePath(path) && seen.add(path) && path !in setOf("manifest.json", "manifest.sig", "packs") &&
                !path.startsWith("packs/") && size in 0..Int.MAX_VALUE.toLong() && hash.matches(Regex("[a-f0-9]{64}")))
            val local = File(root, "$stable/$path")
            val sources = mutableListOf<() -> InputStream>()
            if (stable != "builtin" && local.isFile && local.length() == size) sources.add { local.inputStream() }
            sources.add { asset(path) ?: throw FileNotFoundException() }
            val reuse = sources.firstOrNull { open ->
                runCatching { open().use { sha256(it, limit = size) } == hash }.getOrDefault(false)
            }
            Entry(path, size, hash, reuse)
        }
        require("index.html" in seen)
        return Plan(m, entries, version(stable), shell)
    }

    @Synchronized fun apply(plan: Plan, download: (String) -> InputStream): JSONObject {
        require(trial == null && plan.current == version(active) && plan.minShell <= shell)
        val target = if (active == "slot-a") "slot-b" else "slot-a"
        if (pending != null) commit(active)
        val dir = File(root, target)
        check(dir.deleteRecursively() && dir.mkdirs())
        for (entry in plan.entries) {
            val out = File(dir, entry.path)
            out.parentFile!!.mkdirs()
            val digest = (entry.reuse?.invoke() ?: download(entry.path)).use { input ->
                out.outputStream().use { sha256(input, it, entry.size) }
            }
            require(digest == entry.hash && out.length() == entry.size) { "文件校验失败" }
        }
        File(dir, "manifest.json").writeText(plan.manifest.toString())
        commit(active, target)
        return JSONObject().put("ok", true).put("targetSlot", target).put("bundleVersion", plan.version)
            .put("downloadedFiles", plan.diff.size).put("downloadedBytes", plan.diffBytes)
            .put("reusedFiles", plan.entries.size - plan.diff.size)
    }
}
