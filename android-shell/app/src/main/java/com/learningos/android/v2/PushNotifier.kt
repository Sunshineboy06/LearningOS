package com.learningos.android.v2

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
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

internal fun canPostNotifications(context: Context): Boolean =
    Build.VERSION.SDK_INT < 33 ||
        context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED

internal fun ensureNotificationChannel(context: Context, channel: String) {
    val (name, description) = when (channel) {
        AppUpdatePush.CHANNEL -> "应用更新" to "新版前端与 APK 更新提醒"
        else -> "每日推送" to "今日推送与学习提醒"
    }
    context.getSystemService(NotificationManager::class.java)?.createNotificationChannel(
        NotificationChannel(channel, name, NotificationManager.IMPORTANCE_DEFAULT).apply {
            this.description = description
        }
    )
}

/** 发系统通知；未授权时安静返回 false。app_update 标签会带打开设置页的路由。 */
internal fun postSystemNotification(
    context: Context,
    channel: String,
    title: String,
    body: String,
    tag: String,
    openRoute: String? = null
): Boolean {
    if (!canPostNotifications(context)) return false
    ensureNotificationChannel(context, channel)
    val cleanTitle = sanitizeNotificationText(title, 60, "Learning OS")
    val cleanBody = sanitizeNotificationText(body, 160, "")
    val launch = context.packageManager.getLaunchIntentForPackage(context.packageName)?.apply {
        addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP)
        if (openRoute == AppUpdatePush.OPEN_ROUTE) putExtra(MainActivity.EXTRA_OPEN_ROUTE, openRoute)
    }
    val builder = Notification.Builder(context, channel)
        .setSmallIcon(R.drawable.ic_stat_learningos)
        .setContentTitle(cleanTitle)
        .setContentText(cleanBody)
        .setStyle(Notification.BigTextStyle().bigText(cleanBody))
        .setAutoCancel(true)
    if (launch != null) {
        builder.setContentIntent(
            PendingIntent.getActivity(
                context, notificationIdFor(tag) and 0x7fffffff, launch,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
        )
    }
    return runCatching {
        context.getSystemService(NotificationManager::class.java).notify(notificationIdFor(tag), builder.build())
    }.isSuccess
}

/**
 * 系统通知：Android 13+ 按需申请 POST_NOTIFICATIONS，
 * 有权限时发出可点回应用的普通通知；未授权时安静返回，由页面引导用户开启。
 */
internal class PushNotifier(private val host: MainActivity) {
    private var pending: ((Boolean) -> Unit)? = null
    private val launcher = host.registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        val callback = pending
        pending = null
        callback?.invoke(granted)
    }

    fun granted(): Boolean = canPostNotifications(host)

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
        val isUpdate = tag == AppUpdatePush.TAG
        val posted = postSystemNotification(
            host,
            if (isUpdate) AppUpdatePush.CHANNEL else CHANNEL,
            title,
            body,
            tag,
            if (isUpdate) AppUpdatePush.OPEN_ROUTE else null
        )
        return if (posted) JSONObject().put("ok", true).put("granted", true)
        else JSONObject().put("ok", false).put("granted", true).put("error", "通知发送失败")
    }

    companion object {
        const val CHANNEL = "daily_push"
    }
}
