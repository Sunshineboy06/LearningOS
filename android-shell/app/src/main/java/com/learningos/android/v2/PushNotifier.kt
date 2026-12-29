package com.learningos.android.v2

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.activity.result.contract.ActivityResultContracts
import org.json.JSONObject

/** 通知标题/正文去控制字符并限长，空标题回退到应用名。 */
internal fun sanitizeNotificationText(raw: String, maxChars: Int, fallback: String): String =
    raw.replace(Regex("[\\x00-\\x1F\\x7F]"), " ").trim().take(maxChars).ifBlank { fallback }

/** 同一 tag 的通知互相覆盖，不同 tag 互不干扰。 */
internal fun notificationIdFor(tag: String): Int = tag.ifBlank { "daily_push" }.hashCode()

/**
 * 系统通知（今日推送）：Android 13+ 按需申请 POST_NOTIFICATIONS，
 * 有权限时发出可点回应用的普通通知；未授权时安静返回，由页面引导用户开启。
 */
internal class PushNotifier(private val host: MainActivity) {
    private var pending: ((Boolean) -> Unit)? = null
    private val launcher = host.registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        val callback = pending
        pending = null
        callback?.invoke(granted)
    }

    private fun manager() = host.getSystemService(NotificationManager::class.java)

    fun granted(): Boolean =
        Build.VERSION.SDK_INT < 33 ||
            host.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED

    private fun ensureChannel() {
        manager().createNotificationChannel(
            NotificationChannel(CHANNEL, "每日推送", NotificationManager.IMPORTANCE_DEFAULT).apply {
                description = "今日推送与学习提醒"
            }
        )
    }

    fun requestPermission(reply: (Boolean) -> Unit) {
        if (granted()) return reply(true)
        if (Build.VERSION.SDK_INT < 33 || pending != null) return reply(false)
        pending = reply
        try {
            launcher.launch(Manifest.permission.POST_NOTIFICATIONS)
        } catch (_: Exception) {
            pending = null
            reply(false)
        }
    }

    fun post(title: String, body: String, tag: String): JSONObject {
        if (!granted()) return JSONObject().put("ok", false).put("granted", false)
        val cleanTitle = sanitizeNotificationText(title, 60, "Learning OS")
        val cleanBody = sanitizeNotificationText(body, 160, "")
        ensureChannel()
        val launch = host.packageManager.getLaunchIntentForPackage(host.packageName)?.apply {
            addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP)
        }
        val builder = Notification.Builder(host, CHANNEL)
            .setSmallIcon(R.drawable.ic_book)
            .setContentTitle(cleanTitle)
            .setContentText(cleanBody)
            .setAutoCancel(true)
        if (launch != null) {
            builder.setContentIntent(
                PendingIntent.getActivity(
                    host, 0, launch,
                    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
                )
            )
        }
        val posted = runCatching {
            manager().notify(notificationIdFor(tag), builder.build())
        }.isSuccess
        return if (posted) JSONObject().put("ok", true).put("granted", true)
        else JSONObject().put("ok", false).put("granted", true).put("error", "通知发送失败")
    }

    companion object {
        const val CHANNEL = "daily_push"
    }
}
