package com.learningos.android.v2

import android.content.Context
import android.content.Intent
import android.content.pm.ActivityInfo
import android.net.Uri
import android.os.*
import android.provider.Settings
import android.webkit.JavascriptInterface
import androidx.lifecycle.Lifecycle
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.concurrent.Executors

internal class NativeBridge(private val activity: MainActivity, private val slot: String,
    private val updater: HotUpdater, private val tunnel: EasytierManager) {
    private val motor = if (Build.VERSION.SDK_INT >= 31)
        activity.getSystemService(VibratorManager::class.java).defaultVibrator
        else @Suppress("DEPRECATION") (activity.getSystemService(Context.VIBRATOR_SERVICE) as Vibrator)
    private val linear = motor.hasVibrator() && motor.hasAmplitudeControl()
    private val version = updater.version(slot)
    private var lastPulse = -100L
    private fun ui(action: () -> Unit) = activity.runOnUiThread { if (activity.current(this)) action() }

    @JavascriptInterface fun getShellInfoJson() = JSONObject().put("isNativeAndroid", true)
        .put("shellVersion", BuildConfig.VERSION_NAME).put("shellVersionCode", BuildConfig.VERSION_CODE)
        .put("bundleVersion", version).put("activeSlot", slot).put("hasLinearMotor", linear)
        .put("sdkInt", Build.VERSION.SDK_INT).put("safeArea", activity.safeArea).toString()

    @JavascriptInterface fun markAppReady() = ui { activity.ready() }
    @JavascriptInterface fun restartToPendingBundle() = ui { activity.restart(false) }
    @JavascriptInterface fun rollbackToBuiltinBundle() = ui { activity.restart(true) }
    @JavascriptInterface fun setImmersiveMode(enabled: Boolean) = ui { activity.immersive(enabled) }
    @JavascriptInterface fun setSystemGestureExclusion(cssJson: String) = ui {
        activity.setSystemGestureExclusionRects(cssJson)
    }
    @JavascriptInterface fun setStatusBar(style: String, colorHex: String) = ui {
        activity.statusBar(style != "dark", colorHex)
    }
    @JavascriptInterface fun setOrientationLock(mode: String) = ui {
        activity.requestedOrientation = when (mode) {
            "portrait" -> ActivityInfo.SCREEN_ORIENTATION_PORTRAIT
            "landscape" -> ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
            else -> ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
        }
    }

    @JavascriptInterface fun haptic(pattern: String) = ui {
        if (!activity.lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED) ||
            !activity.hasWindowFocus() || !activity.getSystemService(PowerManager::class.java).isInteractive ||
            !motor.hasVibrator() || Settings.System.getInt(activity.contentResolver, "haptic_feedback_enabled", 1) == 0) return@ui
        fun wave(times: LongArray, vararg amplitudes: Int) = VibrationEffect.createWaveform(times,
            amplitudes.map { if (!linear && it > 0) VibrationEffect.DEFAULT_AMPLITUDE else it }.toIntArray(), -1)
        fun tick(ms: Long, amp: Int) = VibrationEffect.createOneShot(ms, if (linear) amp else VibrationEffect.DEFAULT_AMPLITUDE)
        val effect = when (pattern) {
            "selection" -> tick(9, 86)
            "toggle" -> tick(13, 138)
            "snap" -> wave(longArrayOf(12, 24, 18), 96, 0, 178)
            "toast" -> tick(10, 76)
            "press" -> tick(8, 76)
            "tap" -> tick(16, 158)
            "holdStart" -> wave(longArrayOf(16, 34, 24), 118, 0, 200)
            "holdCancel" -> tick(20, 108)
            "streamFirstToken" -> wave(longArrayOf(8, 12), 72, 132)
            "streamPulse" -> {
                val now = SystemClock.elapsedRealtime()
                if (!linear || now - lastPulse < 95) return@ui
                lastPulse = now
                tick(8, 42)
            }
            "toolDone" -> wave(longArrayOf(12, 36, 16), 88, 0, 128)
            "streamDone" -> wave(longArrayOf(12, 42, 22), 102, 0, 186)
            "error" -> wave(longArrayOf(22, 34, 24), 156, 0, 172)
            else -> return@ui
        }
        runCatching {
            if (Build.VERSION.SDK_INT >= 33) motor.vibrate(effect, VibrationAttributes.createForUsage(VibrationAttributes.USAGE_TOUCH))
            else @Suppress("DEPRECATION") motor.vibrate(effect, android.media.AudioAttributes.Builder()
                .setUsage(android.media.AudioAttributes.USAGE_ASSISTANCE_SONIFICATION).build())
        }
    }

    private fun async(id: String, task: () -> JSONObject) {
        io.execute {
            val result = runCatching(task)
            val payload = result.getOrNull() ?: JSONObject().put("error", when (val error = result.exceptionOrNull()) {
                is IllegalArgumentException -> "参数、签名或文件校验失败，请检查公钥与更新包"
                is UpdateBundleException -> error.message?.takeIf { it.isNotBlank() } ?: "更新包下载或校验失败"
                is java.io.IOException -> "连接或文件读写失败"
                else -> "原生请求失败，请检查伴侣连接与更新文件"
            })
            ui { activity.evaluate("window.__LO_ANDROID_RESOLVE__?.(${JSONObject.quote(id)},${result.isSuccess},${JSONObject.quote(payload.toString())})") }
        }
    }
    @JavascriptInterface fun startP2pTunnelAsync(id: String, config: String) = async(id) { tunnel.start(JSONObject(config)) }
    @JavascriptInterface fun stopP2pTunnelAsync(id: String) = async(id) { tunnel.stop() }
    @JavascriptInterface fun getP2pTunnelStatusJson() = tunnel.status().toString()
    @JavascriptInterface fun discoverCompanionsAsync(id: String, timeoutMs: Int) = async(id) {
        val items = JSONArray()
        for (advert in CompanionDiscovery.discover(timeoutMs)) {
            items.put(JSONObject().put("serverId", advert.serverId).put("serverName", advert.serverName)
                .put("address", advert.address).put("port", advert.port).put("url", advert.url()))
        }
        JSONObject().put("items", items)
    }
    @JavascriptInterface fun checkBundleUpdateAsync(id: String, url: String, fields: String) =
        async(id) { UpdateSource(url, fields).check(updater) }
    @JavascriptInterface fun applyBundleUpdateAsync(id: String, url: String, base: String, fields: String) =
        async(id) { UpdateSource(url, fields).apply(updater, base) }

    private fun resolve(id: String, result: JSONObject, ok: Boolean = true) = ui {
        activity.evaluate("window.__LO_ANDROID_RESOLVE__?.(${JSONObject.quote(id)},$ok,${JSONObject.quote(result.toString())})")
    }
    private fun recording(id: String): RecordReply = { status, error ->
        resolve(id, status ?: JSONObject().put("error", error), status != null)
    }
    private fun outcome(id: String, error: String?) =
        resolve(id, JSONObject().put("ok", error == null).put("error", error))

    @JavascriptInterface fun startClassRecordingAsync(id: String, session: String, opts: String) = ui {
        runCatching {
            val rate = bitrate(JSONObject(opts).optInt("bitrateKbps", 24))
            activity.permission.request(sessionKey(session), rate, recording(id))
        }.onFailure { recording(id)(null, "请检查课堂编号和录音码率") }
    }
    @JavascriptInterface fun pauseClassRecordingAsync(id: String) = ui { AudioRecordService.command("pause", recording(id)) }
    @JavascriptInterface fun resumeClassRecordingAsync(id: String) = ui { AudioRecordService.command("resume", recording(id)) }
    @JavascriptInterface fun stopClassRecordingAsync(id: String) = ui {
        activity.permission.cancel()
        AudioRecordService.command("stop", recording(id))
    }
    @JavascriptInterface fun getClassRecordingStateAsync(id: String) = ui {
        resolve(id, AudioRecordService.state())
    }
    @JavascriptInterface fun listClassAssetsJson(): String = scanClassAssets(activity.filesDir).toString()
    @JavascriptInterface fun captureBoardPhotoAsync(id: String, session: String) = ui {
        activity.camera.capture(session) { resolve(id, it) }
    }
    @JavascriptInterface fun speakEnglishAsync(id: String, text: String, opts: String) = ui {
        runCatching {
            val options = JSONObject(opts)
            val prefetch = options.optString("prefetch", "").takeIf { it.isNotBlank() }
            NativeTtsEngine.speak(activity, text, options.optString("voiceId", "ljspeech"),
                options.optDouble("rate", 1.0).toFloat(), prefetch) { error, source ->
                resolve(id, JSONObject().put("ok", error == null).put("error", error)
                    .put("source", source).put("voiceId", if (source == "piper") options.optString("voiceId", "ljspeech") else null))
            }
        }.onFailure { outcome(id, "请检查朗读选项") }
    }
    @JavascriptInterface fun stopSpeaking() = ui { NativeTtsEngine.stop() }
    @JavascriptInterface fun warmEnglishTts() = ui { NativeTtsEngine.warm(activity) }
    @JavascriptInterface fun localAsrAvailable(): Boolean = LocalAsr.available(activity.filesDir)
    @JavascriptInterface fun transcribeLocalRecordingAsync(
        id: String,
        key: String,
        fileName: String,
        language: String
    ) {
        LocalAsr.transcribeAsync(activity.filesDir, key, fileName, language) { text, error ->
            if (text != null) resolve(id, JSONObject().put("text", text))
            else resolve(id, JSONObject().put("error", error ?: "本地引擎转写失败"), false)
        }
    }
    @JavascriptInterface fun requestNotificationPermissionAsync(id: String) = ui {
        activity.notifier.requestPermission { granted -> resolve(id, JSONObject().put("granted", granted)) }
    }
    @JavascriptInterface fun notifyAsync(id: String, title: String, body: String, tag: String) = ui {
        resolve(id, activity.notifier.post(title, body, tag))
    }
    @JavascriptInterface fun openExternalUrl(url: String): Boolean {
        val safe = externalBrowserUrl(url) ?: return false
        return runCatching {
            val intent = Intent(Intent.ACTION_VIEW, Uri.parse(safe)).addCategory(Intent.CATEGORY_BROWSABLE)
            activity.startActivity(intent)
            true
        }.getOrDefault(false)
    }
    @JavascriptInterface fun getPendingSharedFilesJson() = activity.imports.list().toString()
    @JavascriptInterface fun acknowledgeSharedFile(id: String) = activity.imports.acknowledge(id)

    @JavascriptInterface fun downloadExternalPackAsync(id: String, pack: String, source: String, hash: String) = ui {
        val uri = runCatching { endpoint(source) }.getOrNull()
        if (pack !in packIds || uri?.scheme != "https" || !hash.matches(Regex("[a-f0-9]{64}"))) {
            outcome(id, "扩展包参数无效")
            return@ui
        }
        android.app.AlertDialog.Builder(activity).setTitle("安装离线扩展包")
            .setMessage("从 ${uri.host} 下载并安装 $pack？已有同名包将在校验成功后替换。")
            .setNegativeButton("取消") { _, _ -> outcome(id, "已取消") }
            .setOnCancelListener { outcome(id, "已取消") }
            .setPositiveButton("安装") { _, _ ->
                if (activity.current(this)) downloads.execute {
                    val result = runCatching { installPack(activity.filesDir, pack, source, hash) }
                    outcome(id, if (result.isSuccess) null else "下载或校验失败，请检查来源、文件和存储空间")
                }
            }.show()
    }
    @JavascriptInterface fun listExternalPacksJson(): String {
        val list = JSONArray()
        for (id in packIds) {
            val dir = File(activity.filesDir, "packs/$id")
            val bytes = dir.walkTopDown().filter { it.isFile }.sumOf { it.length() }
            val entry = JSONObject().put("id", id).put("installed", bytes > 0).put("bytes", bytes)
            if (bytes > 0) entry.put("localBaseUrl", "$ORIGIN/packs/$id/")
            list.put(entry)
        }
        return list.toString()
    }

    companion object {
        val io = Executors.newSingleThreadExecutor()
        private val downloads = Executors.newSingleThreadExecutor()
    }
}
