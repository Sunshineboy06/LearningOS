package com.learningos.android.v2

import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.content.ComponentName
import android.content.Context
import org.json.JSONObject
import java.io.File
import java.util.Base64
import java.util.concurrent.Executors

internal data class UpdatePushNotification(val title: String, val body: String, val key: String)

/** 把热更新检查结果转换为系统通知文案与去重键；无更新时返回 null。 */
internal fun updatePushNotification(result: JSONObject): UpdatePushNotification? {
    val hasUpdate = result.optBoolean("hasUpdate", false)
    val requiresShell = result.optBoolean("requiresShellUpgrade", false)
    if (!hasUpdate && !requiresShell) return null
    val latest = result.optString("latestBundleVersion").trim()
        .ifBlank { result.optString("currentBundleVersion").trim() }
    val minShell = result.optInt("minShellVersionCode", 0)
    val mode = if (requiresShell) "shell" else "bundle"
    val key = "$latest|$mode|$minShell"
    return if (requiresShell) {
        val minText = if (minShell > 0) minShell.toString() else "未知"
        UpdatePushNotification(
            "需要更新 Learning OS",
            "新版前端需要安装新版 APK（最低版本 $minText）；点开前往设置查看。",
            key
        )
    } else {
        val notes = result.optString("notes").replace(Regex("\\s+"), " ").trim().take(90)
        val body = if (notes.isNotEmpty()) "$notes；点开前往设置更新。"
        else "新版本 ${latest.ifBlank { "前端" }} 已发布，点开前往设置更新。"
        UpdatePushNotification("发现应用新版本", body, key)
    }
}

/** 安卓应用更新检查与系统通知：前台由页面检查，后台由 JobScheduler 定期检查公网清单。 */
internal object AppUpdatePush {
    const val MANIFEST_URL = "https://learningos2026.xyz/android-bundle/manifest.json"
    const val CHANNEL = "app_update"
    const val TAG = "app_update"
    const val OPEN_ROUTE = "settings"
    const val JOB_ID = 0x4c4f55
    const val INTERVAL_MS = 6 * 60 * 60 * 1000L
    private const val PREFS = "lo_update_push"
    private const val PREF_NOTIFIED = "notified_key"

    fun schedule(context: Context) {
        val jobs = context.getSystemService(JobScheduler::class.java) ?: return
        if (jobs.getPendingJob(JOB_ID) != null) return
        val job = JobInfo.Builder(JOB_ID, ComponentName(context, UpdateCheckJobService::class.java))
            .setPeriodic(INTERVAL_MS)
            .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
            .setPersisted(true)
            .build()
        runCatching { jobs.schedule(job) }
    }

    /** 检查并提醒一次；发送成功返回通知去重键，无更新、未授权或同版本已提醒返回 null。 */
    fun checkAndNotify(context: Context, manifestUrl: String = MANIFEST_URL): String? {
        if (!canPostNotifications(context)) return null
        val updater = HotUpdater(
            File(context.filesDir, "bundles"),
            BuildConfig.VERSION_CODE,
            Base64.getDecoder().decode(BuildConfig.OTA_KEY),
            BuildConfig.DEBUG && BuildConfig.ALLOW_UNSIGNED
        ) { path -> runCatching { context.assets.open("www/$path") }.getOrNull() }
        val result = UpdateSource(manifestUrl, "{}").checkStatus(updater)
        val notice = updatePushNotification(result) ?: return null
        val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        if (prefs.getString(PREF_NOTIFIED, null) == notice.key) return null
        val posted = postSystemNotification(context, CHANNEL, notice.title, notice.body, TAG, OPEN_ROUTE)
        if (!posted) return null
        prefs.edit().putString(PREF_NOTIFIED, notice.key).apply()
        return notice.key
    }
}

class UpdateCheckJobService : JobService() {
    private val worker = Executors.newSingleThreadExecutor()

    override fun onStartJob(params: JobParameters): Boolean {
        worker.execute {
            runCatching { AppUpdatePush.checkAndNotify(applicationContext) }
            jobFinished(params, false)
        }
        return true
    }

    override fun onStopJob(params: JobParameters): Boolean = true

    override fun onDestroy() {
        worker.shutdownNow()
        super.onDestroy()
    }
}
