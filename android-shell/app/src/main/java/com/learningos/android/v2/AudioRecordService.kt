package com.learningos.android.v2

import android.app.*
import android.content.Intent
import android.media.MediaRecorder
import android.os.*
import androidx.core.net.toUri
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.UUID

internal fun sessionKey(id: String) = id.also {
    require(it.matches(Regex("[a-zA-Z0-9_.-]{1,160}")) && it != "." && it != "..")
}
internal fun bitrate(kbps: Int) = kbps.also { require(it == 16 || it == 24) } * 1000

internal const val RECORDING_SEGMENT_TARGET_SECONDS = 7L
internal fun segmentMaxBytes(rate: Int) = rate.toLong() / 8 * RECORDING_SEGMENT_TARGET_SECONDS + 2048L
internal fun segmentFileName(index: Int, uuid: String, ext: String) = "%04d-%s.%s".format(index, uuid, ext)

internal class RecordingStart(private val requestedAt: Long) {
    private var cancelled = false
    fun cancel() { cancelled = true }
    fun valid(now: Long) = !cancelled && now - requestedAt in 0L until 14000L
}

internal class RecordingClock(private var since: Long) {
    private var saved = 0L
    var paused = false
        private set
    fun change(pause: Boolean, now: Long) {
        if (paused == pause) return
        if (pause) saved += now - since else since = now
        paused = pause
    }
    fun millis(now: Long) = saved + if (paused) 0L else now - since
    fun seconds(now: Long) = millis(now) / 1000
}

internal typealias RecordReply = (JSONObject?, String?) -> Unit

private class SegmentEntry(val id: String, val file: File, val startMs: Long) {
    var durationMs = 0L
    var bytes = 0L
    var complete = false
}

class AudioRecordService : Service() {
    // Service callbacks, notification commands and bridge requests serialize on main.
    companion object {
        private const val CHANNEL = "class-recording"
        private var active: AudioRecordService? = null
        private var pending: Pair<RecordingStart, RecordReply>? = null
        private var last: JSONObject? = null
        internal fun begin(host: MainActivity, key: String, rate: Int, gate: RecordingStart, reply: RecordReply) {
            val current = active
            if (current != null) {
                if (current.key == key) reply(current.status(), null) else reply(null, "已有其他课堂正在录音")
                return
            }
            if (pending != null) return reply(null, "正在启动录音")
            last = null
            pending = gate to reply
            try {
                host.startForegroundService(Intent(host, AudioRecordService::class.java)
                    .setAction("start").putExtra("key", key).putExtra("rate", rate))
            } catch (_: Exception) {
                pending = null
                reply(null, "请在前台允许麦克风后重试")
            }
        }
        internal fun command(action: String, reply: RecordReply) {
            val current = active
            if (current == null) {
                if (action == "stop") pending?.first?.cancel()
                if (action == "stop" && last != null) reply(last, null) else reply(null, "当前没有录音")
                return
            }
            runCatching { current.control(action) }
                .onSuccess { reply(it, null) }.onFailure { reply(null, "录音操作失败，请检查麦克风和存储空间") }
        }
        internal fun state(): JSONObject = active?.status() ?: last ?: JSONObject()
            .put("recording", false).put("paused", false).put("elapsedSec", 0).put("segments", JSONArray())
    }

    private var recorder: MediaRecorder? = null
    private lateinit var key: String
    private lateinit var dir: File
    private lateinit var output: File
    private lateinit var clock: RecordingClock
    private var rate = 24000
    private var ext = "ogg"
    private var opusPreferred = true
    private var segmentIndex = 0
    private val segments = mutableListOf<SegmentEntry>()
    private var pendingFile: File? = null
    private var rotateWatchdog: Runnable? = null
    private val main = Handler(Looper.getMainLooper())
    private val notifications by lazy { getSystemService(NotificationManager::class.java) }
    override fun onBind(intent: Intent?) = null

    private fun notice(): Notification {
        val running = recorder != null
        val paused = running && clock.paused
        val builder = Notification.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_learningos).setOngoing(true).setOnlyAlertOnce(true)
            .setContentIntent(PendingIntent.getActivity(this, 0, Intent(this, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE))
            .setContentTitle("课堂录音")
        if (!running) return builder.setContentText("准备录音").build()
        val seconds = clock.seconds(SystemClock.elapsedRealtime())
        fun action(name: String, label: String) = Notification.Action.Builder(null, label,
            PendingIntent.getService(this, 0, Intent(this, AudioRecordService::class.java)
                .setAction(name).setData(("lesson://recording/" + output.name).toUri()), PendingIntent.FLAG_IMMUTABLE)).build()
        return builder.setContentText(if (paused) "已暂停 · ${seconds / 60} 分 ${seconds % 60} 秒" else "正在录音")
            .setWhen(System.currentTimeMillis() - seconds * 1000).setUsesChronometer(!paused)
            .addAction(if (paused) action("resume", "继续") else action("pause", "暂停"))
            .addAction(action("stop", "停止")).build()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action != "start") {
            if (recorder == null) stopSelf(startId)
            else if (intent?.data?.lastPathSegment == output.name) command(intent.action.orEmpty()) { _, _ -> }
            return START_NOT_STICKY
        }
        val gate = pending?.first
        val reply = pending?.second
        pending = null
        try {
            notifications.createNotificationChannel(NotificationChannel(CHANNEL, "课堂录音", NotificationManager.IMPORTANCE_LOW))
            startForeground(21, notice())
            require(reply != null)
            if (gate?.valid(SystemClock.elapsedRealtime()) != true) {
                release()
                reply(null, "录音已取消或启动超时")
                return START_NOT_STICKY
            }
            key = sessionKey(intent.getStringExtra("key").orEmpty())
            dir = File(filesDir, "recordings/$key").apply { mkdirs() }
            rate = intent.getIntExtra("rate", 24000)
            opusPreferred = true
            last = null
            if (Build.VERSION.SDK_INT < 29 || !runCatching { open(dir, rate, true) }.isSuccess)
                open(dir, rate, false)
            clock = RecordingClock(SystemClock.elapsedRealtime())
            active = this
            notifications.notify(21, notice())
            reply(status(), null)
        } catch (_: Exception) {
            release()
            reply?.invoke(null, "无法开始录音，请检查权限和麦克风占用")
        }
        return START_NOT_STICKY
    }

    private fun newSegmentFile(): File {
        val name = segmentFileName(segmentIndex++, UUID.randomUUID().toString(), ext)
        return File(dir, name)
    }

    private fun open(dir: File, rate: Int, opus: Boolean) {
        this.dir = dir
        this.rate = rate
        opusPreferred = opus
        ext = if (opus) "ogg" else "m4a"
        segments.clear()
        segmentIndex = 0
        pendingFile?.delete()
        pendingFile = null
        val file = newSegmentFile()
        try {
            val device = build(rate, opus, file)
            output = file
            segments.add(SegmentEntry(file.name, file, 0L))
            recorder = device
        } catch (e: Exception) {
            file.delete()
            throw e
        }
    }

    @Suppress("DEPRECATION")
    private fun build(rate: Int, opus: Boolean, file: File): MediaRecorder {
        val device = if (Build.VERSION.SDK_INT >= 31) MediaRecorder(this) else MediaRecorder()
        try {
            device.setAudioSource(MediaRecorder.AudioSource.MIC)
            val useOpus = opus && Build.VERSION.SDK_INT >= 29
            device.setOutputFormat(if (useOpus) MediaRecorder.OutputFormat.OGG else MediaRecorder.OutputFormat.MPEG_4)
            device.setAudioEncoder(if (useOpus) MediaRecorder.AudioEncoder.OPUS else MediaRecorder.AudioEncoder.AAC)
            device.setAudioChannels(1)
            device.setAudioSamplingRate(16000)
            device.setAudioEncodingBitRate(rate)
            device.setMaxFileSize(segmentMaxBytes(rate))
            device.setOutputFile(file)
            device.setOnInfoListener { source, what, _ ->
                if (source === recorder) onRecorderInfo(what)
            }
            device.setOnErrorListener { source, _, _ -> if (source === recorder) release() }
            device.prepare()
            device.start()
            return device
        } catch (e: Exception) {
            device.release()
            throw e
        }
    }

    private fun onRecorderInfo(what: Int) {
        when (what) {
            MediaRecorder.MEDIA_RECORDER_INFO_MAX_FILESIZE_APPROACHING -> prepareNext()
            MediaRecorder.MEDIA_RECORDER_INFO_MAX_FILESIZE_REACHED -> {
                if (pendingFile == null) fallbackRotate() else watchRotation()
            }
            MediaRecorder.MEDIA_RECORDER_INFO_NEXT_OUTPUT_FILE_STARTED -> activateNext()
            MediaRecorder.MEDIA_RECORDER_INFO_MAX_DURATION_REACHED -> fallbackRotate()
        }
    }

    private fun prepareNext() {
        if (pendingFile != null || recorder == null) return
        val file = newSegmentFile()
        try {
            recorder!!.setNextOutputFile(file)
            pendingFile = file
        } catch (_: Exception) {
            file.delete()
        }
    }

    private fun watchRotation() {
        cancelWatchdog()
        val runnable = Runnable {
            rotateWatchdog = null
            if (pendingFile != null) fallbackRotate()
        }
        rotateWatchdog = runnable
        main.postDelayed(runnable, 800L)
    }

    private fun cancelWatchdog() {
        rotateWatchdog?.let { main.removeCallbacks(it) }
        rotateWatchdog = null
    }

    private fun activateNext() {
        val file = pendingFile ?: return
        cancelWatchdog()
        pendingFile = null
        val now = clock.millis(SystemClock.elapsedRealtime())
        finalizeCurrent(now)
        segments.add(SegmentEntry(file.name, file, now))
        output = file
        notifications.notify(21, notice())
    }

    private fun finalizeCurrent(nowMs: Long) {
        val current = segments.lastOrNull() ?: return
        if (current.complete) return
        current.complete = true
        current.durationMs = maxOf(0L, nowMs - current.startMs)
        current.bytes = current.file.length()
    }

    /** 连续切文件失败时，用一次极短的停止/重启接续录音，不丢已录分段。 */
    private fun fallbackRotate() {
        cancelWatchdog()
        val old = recorder ?: return
        val now = clock.millis(SystemClock.elapsedRealtime())
        recorder = null
        runCatching { old.stop() }
        finalizeCurrent(now)
        runCatching { old.release() }
        pendingFile?.delete()
        pendingFile = null
        val file = newSegmentFile()
        try {
            recorder = build(rate, opusPreferred && ext == "ogg", file)
            output = file
            segments.add(SegmentEntry(file.name, file, now))
            notifications.notify(21, notice())
        } catch (_: Exception) {
            file.delete()
            release()
        }
    }

    private fun status(running: Boolean = true): JSONObject {
        val now = SystemClock.elapsedRealtime()
        val nowMs = clock.millis(now)
        if (!running) finalizeCurrent(nowMs)
        val list = JSONArray()
        for (entry in segments) {
            val complete = !running || entry.complete
            val duration = if (complete) entry.durationMs else maxOf(0L, nowMs - entry.startMs)
            val bytes = if (complete) entry.bytes else 0L
            list.put(JSONObject().put("id", entry.id).put("fileName", entry.file.name)
                .put("url", "$ORIGIN/recordings/$key/${entry.file.name}").put("startMs", entry.startMs)
                .put("durationMs", duration).put("bytes", bytes).put("complete", complete))
        }
        return JSONObject().put("recording", running)
            .put("paused", running && clock.paused).put("elapsedSec", clock.seconds(now))
            .put("key", key).put("audioPath", "$ORIGIN/recordings/$key/${output.name}")
            .put("audioBytes", output.length()).put("segments", list)
    }

    private fun control(action: String): JSONObject {
        val device = checkNotNull(recorder)
        if (action == "stop") {
            val now = clock.millis(SystemClock.elapsedRealtime())
            try {
                cancelWatchdog()
                clock.change(true, SystemClock.elapsedRealtime())
                recorder = null
                device.stop()
                finalizeCurrent(now)
                check(segments.any { it.bytes > 0 })
                pendingFile?.delete()
                pendingFile = null
                return status(false).also { last = it }
            } finally { release() }
        }
        val pause = action == "pause"
        if (clock.paused != pause) {
            if (pause) device.pause() else device.resume()
            clock.change(pause, SystemClock.elapsedRealtime())
            notifications.notify(21, notice())
        }
        return status()
    }

    private fun release() {
        cancelWatchdog()
        pendingFile?.delete()
        pendingFile = null
        if (active === this) active = null
        recorder?.release()
        recorder = null
        stopForeground(STOP_FOREGROUND_REMOVE)
        stopSelf()
    }
    override fun onDestroy() {
        if (recorder != null) release()
        super.onDestroy()
    }
}
