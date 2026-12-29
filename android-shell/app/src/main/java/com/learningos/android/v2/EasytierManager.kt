package com.learningos.android.v2

import android.content.Context
import android.os.Handler
import android.os.Looper
import androidx.lifecycle.*
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.net.URI
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import kotlin.concurrent.thread

internal class EasytierManager(context: Context) : DefaultLifecycleObserver {
    private val binary = File(context.applicationInfo.nativeLibraryDir, "libeasytier_core.so")
    private val worker = Executors.newSingleThreadExecutor()
    private val handler = Handler(Looper.getMainLooper())
    private var desired: List<String>? = null
    private var child: Process? = null
    private var connected = false
    private var forwarded = false
    private var error: String? = null
    private var started: Long? = null
    private val logs = ArrayDeque<String>()
    private var sleeping = false
    private val sleep = Runnable { worker.execute { suspendTunnel() } }

    init { ProcessLifecycleOwner.get().lifecycle.addObserver(this) }

    override fun onStop(owner: LifecycleOwner) { handler.postDelayed(sleep, 60000) }
    override fun onStart(owner: LifecycleOwner) {
        handler.removeCallbacks(sleep)
        worker.execute { resumeTunnel() }
    }

    @Synchronized private fun suspendTunnel() { sleeping = true; terminate() }
    @Synchronized private fun resumeTunnel() {
        if (sleeping) {
            sleeping = false
            desired?.let { launch(it) }
        }
    }

    @Synchronized fun start(config: JSONObject): JSONObject {
        val name = config.getString("networkName")
        val secret = config.getString("networkSecret")
        val ip = config.getString("clientVirtualIp")
        val pc = config.getString("pcVirtualIp")
        val port = config.getInt("pcCompanionPort")
        val local = config.getInt("localForwardPort")
        val hostname = config.optString("hostname").filter { it.isLetterOrDigit() || it in "-_" }.take(32).ifEmpty { "lo-android" }
        require(name.matches(Regex("[a-zA-Z0-9_-]{4,64}")) && secret.matches(Regex("[a-zA-Z0-9_-]{8,128}")))
        require(privateIp(ip) && privateIp(pc) && port in 1..65535 && local in 1..65535)
        val args = mutableListOf(binary.absolutePath, "--no-tun", "--bind-device", "false", "--no-listener",
            "--hostname", hostname, "--ipv4", "$ip/24", "--network-name", name, "--network-secret", secret,
            "--console-log-level", "info", "--port-forward", "tcp://127.0.0.1:$local/$pc:$port")
        val peers = config.getJSONArray("peers")
        require(peers.length() > 0)
        for (i in 0 until peers.length()) {
            val peer = URI(peers.getString(i).trim())
            require(peer.scheme in setOf("tcp","udp","wg","ws","wss","quic","faketcp") && peer.host != null && peer.userInfo == null)
            args.addAll(listOf("-p", peer.toASCIIString()))
        }
        if (desired != args || child?.isAlive != true || config.optBoolean("forceRestart")) {
            terminate()
            desired = args
            if (!sleeping) launch(args)
        }
        return status()
    }

    private fun launch(args: List<String>) {
        logs.clear()
        error = null
        val process = try {
            ProcessBuilder(args).redirectErrorStream(true).start()
        } catch (_: Exception) { error = "无法启动 EasyTier"; return }
        child = process
        started = System.currentTimeMillis()
        thread(isDaemon = true, name = "EasyTier-output") {
            runCatching {
                process.inputStream.bufferedReader().useLines { lines ->
                    for (line in lines) synchronized(this) {
                        if (child === process) parse(line)
                    }
                }
            }
            process.waitFor()
            synchronized(this) {
                if (child === process) { child = null; error = "EasyTier 已退出" }
            }
        }
    }

    // Never forward raw process output: diagnostics may contain network credentials.
    private fun parse(line: String) {
        val event = when {
            "port forward added" in line -> { forwarded = true; "转发已就绪" }
            "new peer connection added" in line || "manual reconnect succeeded" in line || "new peer added" in line -> {
                connected = true; error = null; "节点已连接"
            }
            "peer connection removed" in line || "peer removed" in line -> { connected = false; "节点已断开" }
            "ERROR " in line -> { error = "隧道连接异常"; "连接异常" }
            else -> return
        }
        if (logs.size == 8) logs.removeFirst()
        logs.addLast(event)
    }

    private fun terminate() {
        val process = child
        child = null
        process?.destroy()
        if (process != null && !process.waitFor(500, TimeUnit.MILLISECONDS)) process.destroyForcibly()
        connected = false
        forwarded = false
        started = null
    }
    @Synchronized fun stop(): JSONObject {
        desired = null
        terminate()
        error = null
        logs.clear()
        return status()
    }
    @Synchronized fun status(): JSONObject {
        val running = child?.isAlive == true
        fun arg(flag: String) = desired?.let { it[it.indexOf(flag) + 1] }
        return JSONObject().put("available", binary.canExecute()).put("running", running)
            .put("connected", running && connected).put("forwardReady", running && forwarded)
            .put("localUrl", arg("--port-forward")?.substringBeforeLast('/')?.replaceFirst("tcp:", "http:"))
            .put("clientVirtualIp", arg("--ipv4")?.substringBefore('/')).put("networkName", arg("--network-name"))
            .put("startedAtMs", started).put("lastError", error).put("recentLogs", JSONArray(logs.toList()))
    }
}
