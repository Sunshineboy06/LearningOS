package com.learningos.android.v2

import android.app.*
import android.content.Context
import android.content.Intent
import android.media.*
import android.media.session.MediaSession
import android.media.session.PlaybackState
import android.os.*
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import java.io.File
import java.util.Locale

class NativeTtsEngine : Service() {
    private class Request(
        val text: String,
        val voice: String,
        val rate: Float,
        val prefetch: String?,
        var reply: ((String?, String?) -> Unit)?
    ) {
        var started = false
        fun respond(error: String?, source: String? = null) {
            reply?.invoke(error, source)
            reply = null
        }
    }
    companion object {
        private const val CHANNEL = "english"
        private var active: NativeTtsEngine? = null
        private var pending: Request? = null
        internal fun speak(host: MainActivity, text: String, voice: String, rate: Float,
            prefetch: String? = null, reply: (String?, String?) -> Unit) {
            if (text.isBlank() || voice !in setOf("ljspeech", "joe") || !rate.isFinite())
                return reply("请检查朗读文本和声音选项", null)
            pending?.respond("已切换朗读")
            pending = Request(text, voice, rate.coerceIn(0.5f, 2f), prefetch, reply)
            try { host.startForegroundService(Intent(host, NativeTtsEngine::class.java)) }
            catch (_: Exception) {
                pending = null
                reply("请在前台启动朗读", null)
            }
        }
        internal fun stop() {
            pending?.respond("已停止")
            pending = null
            active?.finish()
            Piper.clearPrefetch()
        }
        internal fun warm(host: Context) {
            Piper.warm(host.applicationContext)
        }
    }

    private val main = Handler(Looper.getMainLooper())
    private val manager by lazy { getSystemService(AudioManager::class.java) }
    private val attrs = AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA)
        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build()
    private val focus = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
        .setAudioAttributes(attrs).setOnAudioFocusChangeListener({ change ->
            if (change < 0) finish()
        }, main).build()
    private lateinit var session: MediaSession
    private var current: Request? = null
    private var system: TextToSpeech? = null
    private var player: MediaPlayer? = null
    private var wav: File? = null
    private var paused = false
    private var offset = 0
    private var spokenOffset = 0
    private var serial = 0L
    private var source: String? = null
    override fun onBind(intent: Intent?) = null

    override fun onCreate() {
        super.onCreate()
        getSystemService(NotificationManager::class.java).createNotificationChannel(
            NotificationChannel(CHANNEL, "英语朗读", NotificationManager.IMPORTANCE_LOW))
        session = MediaSession(this, "English")
        session.setMetadata(MediaMetadata.Builder().putString(MediaMetadata.METADATA_KEY_TITLE, "英语朗读").build())
        session.setCallback(object : MediaSession.Callback() {
            override fun onStop() = finish()
            override fun onPause() = toggle(true)
            override fun onPlay() = toggle(false)
        }, main)
    }
    private fun publish(state: Int) {
        val actions = PlaybackState.ACTION_STOP or PlaybackState.ACTION_PLAY_PAUSE or
            if (paused) PlaybackState.ACTION_PLAY else PlaybackState.ACTION_PAUSE
        session.setPlaybackState(PlaybackState.Builder().setActions(actions)
            .setState(state, PlaybackState.PLAYBACK_POSITION_UNKNOWN, if (paused) 0f else 1f).build())
        fun button(action: String, title: String, icon: Int) = Notification.Action.Builder(
            android.graphics.drawable.Icon.createWithResource(this, icon), title,
            PendingIntent.getService(this, 0, Intent(this, NativeTtsEngine::class.java).setAction(action),
                PendingIntent.FLAG_IMMUTABLE)).build()
        val note = Notification.Builder(this, CHANNEL).setSmallIcon(R.drawable.ic_stat_learningos)
            .setContentTitle("英语朗读").setOnlyAlertOnce(true).setOngoing(true)
            .setContentIntent(PendingIntent.getActivity(this, 0, Intent(this, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE))
            .setStyle(Notification.MediaStyle().setMediaSession(session.sessionToken).setShowActionsInCompactView(0, 1))
            .addAction(if (paused) button("play", "继续", android.R.drawable.ic_media_play)
                else button("pause", "暂停", android.R.drawable.ic_media_pause))
            .addAction(button("stop", "停止", android.R.drawable.ic_delete)).build()
        startForeground(22, note)
    }
    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val action = intent?.action
        if (action != null) {
            if (current == null || action == "stop") finish() else toggle(action == "pause")
            return START_NOT_STICKY
        }
        val request = pending
        pending = null
        if (request == null && current != null) return START_NOT_STICKY
        clear()
        active = this
        current = request
        publish(PlaybackState.STATE_BUFFERING)
        if (request == null || manager.requestAudioFocus(focus) != AudioManager.AUDIOFOCUS_REQUEST_GRANTED) {
            finish("无法取得音频焦点")
            return START_NOT_STICKY
        }
        session.isActive = true
        main.postDelayed({
            if (current === request && request.reply != null) finish("朗读超时，请重试")
        }, 90_000)
        Piper.worker.execute {
            val result = runCatching {
                val file = File.createTempFile("english", ".wav", cacheDir)
                try {
                    Piper.acquire(applicationContext, request.voice, request.text, request.rate, file)
                } catch (e: Throwable) { file.delete(); throw e }
            }.getOrNull()
            main.post {
                if (request !== current || system != null) result?.delete()
                else if (result == null) fallback(request)
                else play(request, result)
            }
        }
        request.prefetch?.takeIf { it != request.text }?.let { next ->
            Piper.prefetch(applicationContext, request.voice, next, request.rate)
        }
        return START_NOT_STICKY
    }

    private fun play(request: Request, file: File) {
        wav = file
        runCatching {
            val audio = MediaPlayer()
            player = audio
            audio.setAudioAttributes(attrs)
            audio.setDataSource(file.path)
            audio.setOnPreparedListener { if (player === it && current === request) startAudio(request) }
            audio.setOnCompletionListener { if (player === it) finish(null) }
            audio.setOnErrorListener { source, _, _ ->
                if (player === source) fallback(request)
                true
            }
            audio.prepareAsync()
        }.onFailure { fallback(request) }
    }

    private fun fallback(request: Request) {
        player?.release()
        player = null
        runCatching {
            system = TextToSpeech(this) { status ->
                main.post {
                    if (request !== current) return@post
                    val tts = system ?: return@post
                    runCatching {
                        check(status == TextToSpeech.SUCCESS)
                        check(tts.setLanguage(Locale.US) >= 0)
                        val voice = tts.voices.orEmpty().firstOrNull { it.locale == Locale.US && !it.isNetworkConnectionRequired }
                            ?: tts.voices.orEmpty().firstOrNull { it.locale.language == "en" && !it.isNetworkConnectionRequired }
                        if (voice != null) check(tts.setVoice(voice) == TextToSpeech.SUCCESS)
                        check(tts.voice?.isNetworkConnectionRequired == false)
                        tts.setAudioAttributes(attrs)
                        tts.setSpeechRate(request.rate)
                        tts.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
                            override fun onStart(id: String) {}
                            override fun onRangeStart(id: String, start: Int, end: Int, frame: Int) {
                                main.post {
                                    if (request === current && id == serial.toString() && !paused)
                                        spokenOffset = offset + start
                                }
                            }
                            override fun onDone(id: String) {
                                main.post {
                                    if (request === current && id == serial.toString() && !paused) {
                                        offset += chunk(request).length
                                        if (offset >= request.text.length) finish(null) else startAudio(request)
                                    }
                                }
                            }
                            @Deprecated("Legacy callback")
                            override fun onError(id: String) {
                                main.post { if (request === current && id == serial.toString()) finish("朗读失败") }
                            }
                        })
                        startAudio(request)
                    }.onFailure { finish("请在系统语音设置中安装离线英语语音") }
                }
            }
        }.onFailure { finish("无法初始化系统朗读") }
    }

    private fun chunk(request: Request): String {
        val end = minOf(request.text.length, offset + TextToSpeech.getMaxSpeechInputLength())
        val part = request.text.substring(offset, end)
        if (end == request.text.length) return part
        val boundary = part.indexOfLast { it.isWhitespace() }
        return if (boundary > 0) part.take(boundary + 1) else part.dropLast(if (part.last().isHighSurrogate()) 1 else 0)
    }
    private fun startAudio(request: Request) {
        runCatching {
            val audio = player
            if (audio != null) {
                audio.start()
                source = "piper"
            } else {
                check(system?.speak(chunk(request), TextToSpeech.QUEUE_FLUSH, null, (++serial).toString()) == TextToSpeech.SUCCESS)
                source = "system"
            }
            paused = false
            request.started = true
            publish(PlaybackState.STATE_PLAYING)
        }.onFailure { finish("无法播放英语语音") }
    }
    private fun toggle(pause: Boolean) {
        val request = current ?: return
        if (!request.started || paused == pause) return
        if (!pause) return startAudio(request)
        paused = true
        if (system != null && spokenOffset in offset until request.text.length) offset = spokenOffset
        serial++
        player?.pause()
        system?.stop()
        publish(PlaybackState.STATE_PAUSED)
    }
    private fun clear() {
        current?.respond("已停止")
        current = null
        player?.release()
        player = null
        wav?.delete()
        wav = null
        system?.stop()
        system?.shutdown()
        system = null
        offset = 0
        spokenOffset = 0
        paused = false
        source = null
    }
    private fun finish(error: String? = "已停止") {
        val request = current
        if (error == null) request?.respond(null, source ?: "piper") else request?.respond(error, null)
        clear()
        session.isActive = false
        manager.abandonAudioFocusRequest(focus)
        stopForeground(STOP_FOREGROUND_REMOVE)
        stopSelf()
    }
    override fun onDestroy() {
        if (active === this) active = null
        clear()
        manager.abandonAudioFocusRequest(focus)
        session.release()
        super.onDestroy()
    }
}
