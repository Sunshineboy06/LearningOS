package com.learningos.android.v2

import android.Manifest
import android.content.pm.PackageManager
import android.webkit.PermissionRequest
import androidx.activity.result.contract.ActivityResultContracts

internal enum class WebPermissionAction { DENY, GRANT, ASK_CAMERA }

internal fun webPermissionAction(
    origin: String?,
    resources: Array<out String>?,
    cameraGranted: Boolean
): WebPermissionAction {
    val wanted = resources?.toSet().orEmpty()
    // Only the bundled app page may use the camera, and only video capture (QR scanning never needs the mic).
    if (wanted != setOf(PermissionRequest.RESOURCE_VIDEO_CAPTURE)) return WebPermissionAction.DENY
    if (origin?.trimEnd('/') != ORIGIN) return WebPermissionAction.DENY
    return if (cameraGranted) WebPermissionAction.GRANT else WebPermissionAction.ASK_CAMERA
}

internal class WebCameraPermission(private val host: MainActivity) {
    private var pending: PermissionRequest? = null
    private val launcher = host.registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        val request = pending
        pending = null
        if (request == null) return@registerForActivityResult
        if (granted) request.grant(arrayOf(PermissionRequest.RESOURCE_VIDEO_CAPTURE)) else request.deny()
    }

    fun handle(request: PermissionRequest?) {
        if (request == null) return
        val granted = host.checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED
        when (webPermissionAction(request.origin?.toString(), request.resources, granted)) {
            WebPermissionAction.GRANT -> request.grant(arrayOf(PermissionRequest.RESOURCE_VIDEO_CAPTURE))
            WebPermissionAction.DENY -> request.deny()
            WebPermissionAction.ASK_CAMERA -> {
                pending?.deny()
                pending = request
                try {
                    launcher.launch(Manifest.permission.CAMERA)
                } catch (_: Exception) {
                    pending = null
                    request.deny()
                }
            }
        }
    }

    fun cancel() {
        pending?.deny()
        pending = null
    }
}
