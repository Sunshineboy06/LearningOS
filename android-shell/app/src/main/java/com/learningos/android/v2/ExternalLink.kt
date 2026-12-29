package com.learningos.android.v2

import java.net.URI

internal fun externalBrowserUrl(raw: String?): String? {
    val value = raw?.trim().orEmpty()
    if (value.isEmpty() || value.length > 2048) return null
    if (value.any { it.code < 0x20 || it.code == 0x7f }) return null
    val uri = runCatching { URI(value) }.getOrNull() ?: return null
    val scheme = uri.scheme?.lowercase() ?: return null
    if (scheme != "http" && scheme != "https" && scheme != "mailto") return null
    if (scheme != "mailto" && (uri.host.isNullOrBlank() || uri.rawUserInfo != null)) return null
    if (scheme == "mailto" && uri.schemeSpecificPart.isNullOrBlank()) return null
    return uri.toString()
}
