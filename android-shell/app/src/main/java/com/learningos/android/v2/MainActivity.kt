package com.learningos.android.v2

import android.annotation.SuppressLint
import android.content.res.Configuration
import android.graphics.Color
import android.graphics.Rect
import android.net.Uri
import android.os.*
import android.view.View
import android.webkit.*
import android.widget.FrameLayout
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.core.view.*
import androidx.core.graphics.toColorInt
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.Base64

internal class StatusBarMode(private val applyVisibility: (Boolean) -> Unit) {
    var enabled = false
        private set

    fun set(immersive: Boolean = true) {
        enabled = immersive
        applyVisibility(enabled)
    }

    fun focusChanged(hasFocus: Boolean) {
        if (hasFocus) applyVisibility(enabled)
    }
}

internal fun initialImmersive(saved: Boolean?): Boolean = saved ?: false

internal data class DisplayRefreshMode(
    val id: Int,
    val width: Int,
    val height: Int,
    val refreshRate: Float
)

internal fun pickHighRefreshModeId(
    modes: List<DisplayRefreshMode>,
    width: Int,
    height: Int,
    peakRefreshRate: Float
): Int? {
    val matching = modes.filter { it.width == width && it.height == height }
    if (matching.isEmpty()) return null
    if (peakRefreshRate <= 0f) return matching.maxByOrNull { it.refreshRate }?.id
    val bounded = matching.filter { it.refreshRate <= peakRefreshRate + 0.5f }
    return if (bounded.isNotEmpty()) {
        bounded.maxByOrNull { it.refreshRate }?.id
    } else {
        matching.minByOrNull { it.refreshRate }?.id
    }
}

class MainActivity : ComponentActivity() {
    private val statusMode = StatusBarMode { enabled ->
        WindowCompat.getInsetsController(window, container).apply {
            systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            if (enabled) hide(WindowInsetsCompat.Type.statusBars())
            else show(WindowInsetsCompat.Type.statusBars())
        }
        ViewCompat.requestApplyInsets(container)
    }
    internal val camera = BoardCameraHelper(this)
    internal val permission = RecordingPermission(this)
    internal val webCamera = WebCameraPermission(this)
    internal val notifier = PushNotifier(this)
    internal val imports = SharedImports(this)
    internal val files = FileChooserHelper(this)
    private val main = Handler(Looper.getMainLooper())
    private lateinit var container: FrameLayout
    private lateinit var strip: View
    private lateinit var updater: HotUpdater
    private var web: WebView? = null
    private var bridge: NativeBridge? = null
    private var fetch: CompanionFetch? = null
    private var pendingRoute: String? = null
    private var pageReady = false
    @Volatile internal var safeArea = JSONObject()
    private val watchdog = Runnable { if (updater.trial != null) restart(false) }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        applyHighRefreshRate()
        WindowCompat.setDecorFitsSystemWindows(window, false)
        container = FrameLayout(this)
        strip = View(this)
        setContentView(container)
        val light = resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK != Configuration.UI_MODE_NIGHT_YES
        statusBar(light, "")
        immersive(initialImmersive(savedInstanceState?.getBoolean(IMMERSIVE)))
        ViewCompat.setOnApplyWindowInsetsListener(container) { _, insets ->
            // A transient swipe must not move the page. Keep cutout and navigation insets.
            val types = if (statusMode.enabled) WindowInsetsCompat.Type.navigationBars() or
                WindowInsetsCompat.Type.captionBar() else WindowInsetsCompat.Type.systemBars()
            val bars = insets.getInsets(types or WindowInsetsCompat.Type.displayCutout())
            val density = resources.displayMetrics.density.toDouble()
            safeArea = JSONObject().put("top", bars.top / density).put("bottom", bars.bottom / density)
                .put("left", bars.left / density).put("right", bars.right / density)
            strip.layoutParams = FrameLayout.LayoutParams(-1, bars.top)
            val ime = insets.getInsets(WindowInsetsCompat.Type.ime()).bottom
            container.setPadding(0, 0, 0, (ime - bars.bottom).coerceAtLeast(0))
            injectInsets()
            insets
        }
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                val view = web ?: return finish()
                view.evaluateJavascript("Boolean(window.__LO_ANDROID_BACK__ && window.__LO_ANDROID_BACK__())") {
                    if (web === view && it != "true") {
                        if (view.canGoBack()) view.goBack() else moveTaskToBack(true)
                    }
                }
            }
        })
        if (tunnel == null) tunnel = EasytierManager(applicationContext)
        updater = HotUpdater(File(filesDir, "bundles"), BuildConfig.VERSION_CODE,
            Base64.getDecoder().decode(BuildConfig.OTA_KEY), BuildConfig.DEBUG && BuildConfig.ALLOW_UNSIGNED) { path ->
                runCatching { assets.open("www/$path") }.getOrNull()
            }
        pendingRoute = safeRoute(intent?.getStringExtra(EXTRA_OPEN_ROUTE))
        restart(false)
        AppUpdatePush.schedule(applicationContext)
        if (savedInstanceState == null && intent.flags and android.content.Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY == 0)
            imports.accept(intent)
    }

    override fun onNewIntent(intent: android.content.Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        imports.accept(intent)
        safeRoute(intent.getStringExtra(EXTRA_OPEN_ROUTE))?.let(::openRoute)
    }

    private fun safeRoute(raw: String?): String? = raw?.takeIf { it in OPEN_ROUTES }

    internal fun openRoute(route: String) {
        val safe = safeRoute(route) ?: return
        if (pageReady && web != null) {
            evaluate("window.location.hash = ${JSONObject.quote("#/$safe")}")
        } else {
            pendingRoute = safe
        }
    }

    internal fun immersive(enabled: Boolean) = statusMode.set(enabled)

    private fun applyHighRefreshRate() {
        val display = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) display else windowManager.defaultDisplay
        val modes = display?.supportedModes ?: return
        val current = display.mode ?: return
        val peak = runCatching {
            android.provider.Settings.System.getFloat(contentResolver, "peak_refresh_rate", 0f)
        }.getOrDefault(0f)
        val target = pickHighRefreshModeId(
            modes.map { DisplayRefreshMode(it.modeId, it.physicalWidth, it.physicalHeight, it.refreshRate) },
            current.physicalWidth,
            current.physicalHeight,
            peak
        ) ?: return
        val attrs = window.attributes
        if (attrs.preferredDisplayModeId != target) {
            attrs.preferredDisplayModeId = target
            window.attributes = attrs
        }
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        statusMode.focusChanged(hasFocus)
    }

    override fun onSaveInstanceState(outState: Bundle) {
        outState.putBoolean(IMMERSIVE, statusMode.enabled)
        super.onSaveInstanceState(outState)
    }

    internal fun statusBar(darkIcons: Boolean, color: String) {
        WindowCompat.getInsetsController(window, container).apply {
            isAppearanceLightStatusBars = darkIcons
            isAppearanceLightNavigationBars = darkIcons
        }
        strip.setBackgroundColor(runCatching { color.toColorInt() }.getOrDefault(Color.TRANSPARENT))
    }
    internal fun current(source: NativeBridge) = bridge === source && !isDestroyed && !isFinishing
    internal fun setSystemGestureExclusionRects(cssJson: String) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return
        val view = web ?: return
        val density = resources.displayMetrics.density
        val width = view.width
        val height = view.height
        val rects = runCatching {
            val arr = JSONArray(cssJson)
            (0 until arr.length()).mapNotNull { index ->
                val obj = arr.optJSONObject(index) ?: return@mapNotNull null
                val left = (obj.optDouble("x", 0.0) * density).toInt().coerceIn(0, width)
                val top = (obj.optDouble("y", 0.0) * density).toInt().coerceIn(0, height)
                val right = ((obj.optDouble("x", 0.0) + obj.optDouble("width", 0.0)) * density)
                    .toInt().coerceIn(0, width)
                val bottom = ((obj.optDouble("y", 0.0) + obj.optDouble("height", 0.0)) * density)
                    .toInt().coerceIn(0, height)
                Rect(left, top, right, bottom).takeIf { it.width() > 0 && it.height() > 0 }
            }
        }.getOrDefault(emptyList())
        view.systemGestureExclusionRects = rects
    }
    internal fun evaluate(script: String) { web?.evaluateJavascript(script, null) }
    private fun injectInsets() = evaluate("Object.entries($safeArea).forEach(([k,v])=>document.documentElement.style.setProperty('--m-safe-'+k,v+'px'))")

    internal fun ready() {
        imports.page(true)
        if (updater.trial == null) return
        main.removeCallbacks(watchdog)
        if (!runCatching { updater.readyAt(SystemClock.uptimeMillis()) }.getOrDefault(false)) restart(false)
    }

    private fun detach() {
        main.removeCallbacks(watchdog)
        permission.cancel()
        webCamera.cancel()
        imports.page(false)
        bridge = null
        pageReady = false
        fetch?.close()
        fetch = null
        val old = web
        web = null
        container.removeAllViews()
        old?.destroy()
    }
    internal fun restart(builtin: Boolean) {
        detach()
        NativeBridge.io.execute {
            val slot = runCatching {
                if (builtin) updater.reset() else updater.failTrial()
                updater.boot()
            }.getOrDefault("builtin")
            main.post { if (!isDestroyed && !isFinishing) show(slot) }
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun show(slot: String) {
        val view = WebView(this)
        web = view
        pageReady = false
        val initialRoute = pendingRoute
        pendingRoute = null
        val loader = BundleAssetLoader(this, slot)
        val requests = CompanionFetch(cacheDir)
        fetch = requests
        val api = NativeBridge(this, slot, updater, tunnel!!)
        bridge = api
        view.setBackgroundColor(getColor(R.color.sky))
        // 原生滚动条全部关闭：应用内只允许网页层绘制液态玻璃短小滑块。
        view.isVerticalScrollBarEnabled = false
        view.isHorizontalScrollBarEnabled = false
        view.overScrollMode = View.OVER_SCROLL_NEVER
        view.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            cacheMode = WebSettings.LOAD_NO_CACHE
            setSupportZoom(false)
            builtInZoomControls = false
            displayZoomControls = false
            mediaPlaybackRequiresUserGesture = false
        }
        view.addJavascriptInterface(api, "__LO_ANDROID__")
        view.addJavascriptInterface(requests, "__LO_LAN__")
        view.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(v: WebView, r: WebResourceRequest) =
                !r.isForMainFrame || r.url.scheme != "https" || r.url.authority != HOST || r.url.path !in setOf("/", "/index.html")

            override fun shouldInterceptRequest(v: WebView, r: WebResourceRequest): WebResourceResponse? {
                val uri = r.url
                if (uri.scheme != "https") return denied()
                if (uri.authority != HOST) return if (r.isForMainFrame) denied() else null
                if (uri.path?.startsWith("/__companion/") == true)
                    return if (r.isForMainFrame) denied() else requests.take(uri.lastPathSegment.orEmpty())
                if (r.isForMainFrame && uri.path !in setOf("/", "/index.html")) return denied()
                return loader.load(uri)
            }
            override fun onPageFinished(v: WebView, url: String) {
                if (v !== web) return
                pageReady = true
                injectInsets()
                pendingRoute?.let { route ->
                    pendingRoute = null
                    evaluate("window.location.hash = ${JSONObject.quote("#/$route")}")
                }
            }
            override fun onRenderProcessGone(v: WebView, detail: RenderProcessGoneDetail): Boolean {
                if (v === web) {
                    if (slot == "builtin") {
                        detach()
                        finish()
                    } else restart(updater.trial == null)
                }
                return true
            }
        }
        view.webChromeClient = object : WebChromeClient() {
            override fun onPermissionRequest(request: PermissionRequest?) {
                webCamera.handle(request)
            }

            override fun onShowFileChooser(
                v: WebView?,
                callback: ValueCallback<Array<Uri>>?,
                params: FileChooserParams?
            ): Boolean {
                if (callback == null || params == null) return false
                return files.open(params, callback)
            }
        }
        container.addView(view, -1, -1)
        container.addView(strip, strip.layoutParams ?: FrameLayout.LayoutParams(-1, 0))
        ViewCompat.requestApplyInsets(container)
        if (updater.trial != null) {
            main.postAtTime(watchdog, updater.arm(SystemClock.uptimeMillis()))
        }
        view.loadUrl(if (initialRoute != null) "$ORIGIN/#/$initialRoute" else "$ORIGIN/")
    }

    override fun onDestroy() {
        detach()
        imports.close()
        super.onDestroy()
    }
    companion object {
        const val EXTRA_OPEN_ROUTE = "lo_open_route"
        private const val IMMERSIVE = "immersive"
        private val OPEN_ROUTES = setOf("settings")
        private var tunnel: EasytierManager? = null
    }
}
