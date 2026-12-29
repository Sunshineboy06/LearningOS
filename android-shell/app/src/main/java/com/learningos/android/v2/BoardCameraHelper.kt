package com.learningos.android.v2

import android.Manifest.permission.*
import android.content.pm.PackageManager.PERMISSION_GRANTED
import android.os.Build
import android.os.SystemClock
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.content.FileProvider
import org.json.JSONObject
import java.io.File
import java.util.UUID

internal class BoardCameraHelper(private val host: MainActivity) {
    private var pending: File? = null
    private var complete: ((JSONObject) -> Unit)? = null
    private val camera = host.registerForActivityResult(ActivityResultContracts.TakePicture()) { ok ->
        finish(ok, "拍照已取消或未生成照片")
    }
    private fun finish(ok: Boolean, error: String) {
        val file = pending ?: return
        pending = null
        val valid = ok && file.length() > 0 && runCatching {
            file.inputStream().use { sharedExtension(it.readHeader()) == "jpg" }
        }.getOrDefault(false)
        val result = JSONObject().put("ok", valid)
        if (valid) {
            val path = file.relativeTo(host.filesDir).invariantSeparatorsPath
            result.put("localUrl", "$ORIGIN/$path").put("filePath", file.path).put("bytes", file.length())
        } else {
            file.delete()
            result.put("error", error)
        }
        complete?.invoke(result)
        complete = null
    }
    fun capture(session: String, reply: (JSONObject) -> Unit) {
        if (pending != null) return reply(JSONObject().put("ok", false).put("error", "相机正在使用"))
        try {
            val dir = File(host.filesDir, "captures/${sessionKey(session)}")
            dir.mkdirs()
            val file = File(dir, "${UUID.randomUUID()}.jpg")
            pending = file
            complete = reply
            check(file.createNewFile())
            camera.launch(FileProvider.getUriForFile(host, host.packageName + ".board", file))
        } catch (_: Exception) {
            if (pending != null) finish(false, "无法启动相机")
            else reply(JSONObject().put("ok", false).put("error", "课堂编号无效"))
        }
    }
}

internal class RecordingPermission(private val host: MainActivity) {
    private var start: RecordingStart? = null
    fun cancel() { start?.cancel() }
    private var pending: (() -> Unit)? = null
    private val launcher = host.registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) {
        val action = pending
        pending = null
        action?.invoke()
    }
    fun request(session: String, rate: Int, reply: RecordReply) {
        if (pending != null) return reply(null, "请先完成授权")
        val gate = RecordingStart(SystemClock.elapsedRealtime())
        start = gate
        val permissions = mutableListOf(RECORD_AUDIO)
        if (Build.VERSION.SDK_INT >= 33) permissions.add(POST_NOTIFICATIONS)
        permissions.removeAll { host.checkSelfPermission(it) == PERMISSION_GRANTED }
        if (permissions.isEmpty()) return AudioRecordService.begin(host, session, rate, gate, reply)
        pending = {
            when {
                !gate.valid(SystemClock.elapsedRealtime()) -> reply(null, "授权超时或录音已取消")
                host.checkSelfPermission(RECORD_AUDIO) != PERMISSION_GRANTED -> reply(null, "录音需要麦克风权限")
                else -> AudioRecordService.begin(host, session, rate, gate, reply)
            }
        }
        try { launcher.launch(permissions.toTypedArray()) } catch (_: Exception) {
            pending = null
            reply(null, "无法请求录音权限")
        }
    }
}
