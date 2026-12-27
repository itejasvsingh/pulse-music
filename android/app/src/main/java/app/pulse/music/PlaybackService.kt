package app.pulse.music

import android.app.PendingIntent
import android.content.Intent
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.util.Log
import androidx.annotation.OptIn
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.Timeline
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DefaultDataSource
import androidx.media3.datasource.DefaultHttpDataSource
import androidx.media3.datasource.ResolvingDataSource
import androidx.media3.exoplayer.DefaultLoadControl
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.exoplayer.source.ShuffleOrder.DefaultShuffleOrder
import androidx.media3.session.MediaSession
import androidx.media3.session.MediaSessionService
import java.util.concurrent.Executors
import kotlin.math.abs
import org.json.JSONArray
import org.json.JSONObject

/**
 * Owns the player, the queue and everything that decides what plays next, so music carries on when
 * the screen is locked, the app is closed or the web page is gone. The page only sends commands and
 * shows what [snapshot] says. Everything here runs on the main thread.
 */
@OptIn(UnstableApi::class)
class PlaybackService : MediaSessionService() {

    private lateinit var player: ExoPlayer
    private lateinit var links: StreamLinks
    private var session: MediaSession? = null
    private val main = Handler(Looper.getMainLooper())
    private val background = Executors.newSingleThreadExecutor()

    /** Called with true when the queue itself changed, not just what is playing. */
    var onChange: ((queueChanged: Boolean) -> Unit)? = null

    private var revision = 0
    private var skippedInARow = 0
    private var radio = true
    private var radioBusy = false
    private var advanceWhenRadioArrives = false
    private var sleep: JSONObject? = null
    private var error: String? = null

    override fun onCreate() {
        super.onCreate()
        links = StreamLinks(OfflineSongs(this))
        val http = DefaultHttpDataSource.Factory()
            .setConnectTimeoutMs(15_000)
            .setReadTimeoutMs(20_000)
        val sources = ResolvingDataSource.Factory(DefaultDataSource.Factory(this, http), links)
        player = ExoPlayer.Builder(this)
            .setMediaSourceFactory(
                DefaultMediaSourceFactory(sources).setLoadErrorHandlingPolicy(links.retryPolicy)
            )
            .setLoadControl(
                // Load well ahead, including into the next song, to ride out weak signal
                DefaultLoadControl.Builder()
                    .setBufferDurationsMs(120_000, 300_000, 1_000, 2_000)
                    .build()
            )
            .setAudioAttributes(
                AudioAttributes.Builder()
                    .setUsage(C.USAGE_MEDIA)
                    .setContentType(C.AUDIO_CONTENT_TYPE_MUSIC)
                    .build(),
                /* handleAudioFocus = */ true
            )
            .setHandleAudioBecomingNoisy(true)
            // Keeps the processor and Wi-Fi awake while music plays with the screen off
            .setWakeMode(C.WAKE_MODE_NETWORK)
            .build()
        player.addListener(listener)
        session = MediaSession.Builder(this, player)
            .setSessionActivity(
                PendingIntent.getActivity(
                    this,
                    0,
                    Intent(this, MainActivity::class.java),
                    PendingIntent.FLAG_IMMUTABLE
                )
            )
            .build()
        instance = this
    }

    override fun onGetSession(controllerInfo: MediaSession.ControllerInfo) = session

    override fun onDestroy() {
        instance = null
        main.removeCallbacksAndMessages(null)
        background.shutdownNow()
        session?.release()
        session = null
        player.release()
        super.onDestroy()
    }

    // Commands from the page

    fun play(tracks: JSONArray, index: Int, positionMs: Long, revision: Int) {
        val items = tracks.toMediaItems()
        if (index !in items.indices) return
        this.revision = revision
        links.forgetFailures()
        skippedInARow = 0
        advanceWhenRadioArrives = false
        player.setMediaItems(items, index, positionMs)
        startShuffleFromCurrent()
        player.prepare()
        player.play()
    }

    /** Applies queue edits around the current song without interrupting it. */
    fun edit(tracks: JSONArray, index: Int, revision: Int) {
        val items = tracks.toMediaItems()
        val playing = player.currentMediaItem?.mediaId ?: return
        val target = items.indices.filter { items[it].mediaId == playing }.minByOrNull { abs(it - index) }
            ?: return
        this.revision = revision
        val current = player.currentMediaItemIndex
        // After the current song first, so its index stays right while the part before it changes
        replace(current + 1, player.mediaItemCount, items.drop(target + 1))
        replace(0, current, items.take(target))
    }

    /** Replaces only the part of the range that differs, to keep songs that are already loaded. */
    private fun replace(from: Int, to: Int, items: List<MediaItem>) {
        val old = (from until to).map { player.getMediaItemAt(it).mediaId }
        val new = items.map { it.mediaId }
        val same = old.zip(new).takeWhile { (a, b) -> a == b }.size
        val sameEnd = old.drop(same).asReversed().zip(new.drop(same).asReversed())
            .takeWhile { (a, b) -> a == b }.size
        if (old.size - sameEnd > same) player.removeMediaItems(from + same, to - sameEnd)
        if (new.size - sameEnd > same) player.addMediaItems(from + same, items.subList(same, items.size - sameEnd))
    }

    fun resume() {
        error = null
        when (player.playbackState) {
            Player.STATE_IDLE -> {
                links.forgetFailures()
                player.prepare()
            }
            Player.STATE_ENDED -> player.seekToDefaultPosition()
        }
        player.play()
    }

    fun pause() = player.pause()

    fun next() {
        when {
            player.hasNextMediaItem() -> player.seekToNextMediaItem()
            radio -> {
                advanceWhenRadioArrives = true
                addRadio()
            }
        }
        resume()
    }

    fun previous() {
        player.seekToPrevious()
        resume()
    }

    fun seekTo(positionMs: Long) = player.seekTo(positionMs)

    fun setOptions(options: JSONObject) {
        player.repeatMode = when (options.optString("repeat")) {
            "one" -> Player.REPEAT_MODE_ONE
            "all" -> Player.REPEAT_MODE_ALL
            else -> Player.REPEAT_MODE_OFF
        }
        val shuffle = options.optBoolean("shuffle")
        if (shuffle != player.shuffleModeEnabled) {
            player.shuffleModeEnabled = shuffle
            startShuffleFromCurrent()
        }
        player.setPlaybackSpeed(options.optDouble("rate", 1.0).toFloat())
        links.quality = options.optString("quality", "160kbps")
        radio = options.optBoolean("radio", true)
        setSleep(options.optJSONObject("sleep"))
        scheduleRadio()
    }

    private fun setSleep(timer: JSONObject?) {
        sleep = timer
        main.removeCallbacks(sleepNow)
        player.pauseAtEndOfMediaItems = timer?.optString("mode") == "end_of_track"
        if (timer?.optString("mode") == "minutes") {
            main.postDelayed(sleepNow, (timer.getLong("endsAt") - System.currentTimeMillis()).coerceAtLeast(0))
        }
    }

    private val sleepNow = Runnable {
        player.pause()
        setSleep(null)
        onChange?.invoke(false)
    }

    /** Otherwise the current song can land near the end of the shuffled order and cut it short. */
    private fun startShuffleFromCurrent() {
        val count = player.mediaItemCount
        if (!player.shuffleModeEnabled || count == 0) return
        val current = player.currentMediaItemIndex
        val order = listOf(current) + (0 until count).filter { it != current }.shuffled()
        player.setShuffleOrder(DefaultShuffleOrder(order.toIntArray(), System.nanoTime()))
    }

    // Radio: similar songs added while the last one still plays, so there is never a silent gap

    private val radioCheck = Runnable { addRadio() }

    private fun scheduleRadio(delayMs: Long = 10_000) {
        main.removeCallbacks(radioCheck)
        if (radio && needsMoreSongs()) main.postDelayed(radioCheck, delayMs)
    }

    private fun needsMoreSongs() = player.mediaItemCount > 0 &&
        player.repeatMode == Player.REPEAT_MODE_OFF && !player.hasNextMediaItem()

    private fun addRadio() {
        if (radioBusy || !radio || !needsMoreSongs()) return
        val seed = player.currentMediaItem ?: return
        val track = seed.track ?: return
        radioBusy = true
        background.execute {
            val found = runCatching { PulseApi.related(track) }
            main.post {
                radioBusy = false
                if (instance !== this || !radio || !needsMoreSongs()) return@post
                val known = (0 until player.mediaItemCount).map { player.getMediaItemAt(it).mediaId }.toSet()
                val added = found.getOrNull().orEmpty().map { it.toMediaItem() }.filter { it.mediaId !in known }
                log("radio added ${added.size} ${found.exceptionOrNull() ?: ""}")
                if (added.isEmpty()) {
                    advanceWhenRadioArrives = false
                    if (found.isFailure) scheduleRadio(30_000)
                    return@post
                }
                val ended = player.playbackState == Player.STATE_ENDED
                player.addMediaItems(added)
                if (advanceWhenRadioArrives || ended) player.seekToNextMediaItem()
                advanceWhenRadioArrives = false
            }
        }
    }

    // What the page shows

    fun snapshot(withQueue: Boolean): JSONObject {
        val state = player.playbackState
        val active = player.playWhenReady &&
            player.playbackSuppressionReason == Player.PLAYBACK_SUPPRESSION_REASON_NONE &&
            (state == Player.STATE_READY || state == Player.STATE_BUFFERING)
        return JSONObject()
            .put("type", "state")
            .put("revision", revision)
            .put("appVersion", BuildConfig.VERSION_NAME)
            .put("index", if (player.mediaItemCount == 0) -1 else player.currentMediaItemIndex)
            .put("playing", active)
            .put("loading", active && state == Player.STATE_BUFFERING)
            .put("position", player.currentPosition / 1000.0)
            .put("duration", player.duration.coerceAtLeast(0) / 1000.0)
            .put("repeat", when (player.repeatMode) {
                Player.REPEAT_MODE_ONE -> "one"
                Player.REPEAT_MODE_ALL -> "all"
                else -> "off"
            })
            .put("shuffle", player.shuffleModeEnabled)
            .put("rate", player.playbackParameters.speed.toDouble())
            .put("sleep", sleep ?: JSONObject.NULL)
            .put("error", error ?: JSONObject.NULL)
            .apply {
                if (withQueue) {
                    put("queue", JSONArray((0 until player.mediaItemCount).mapNotNull { player.getMediaItemAt(it).track }))
                }
            }
    }

    private val listener = object : Player.Listener {
        override fun onMediaItemTransition(mediaItem: MediaItem?, reason: Int) = log("song change reason=$reason")

        override fun onIsPlayingChanged(isPlaying: Boolean) {
            if (isPlaying) {
                skippedInARow = 0
                error = null
            }
            log("isPlaying=$isPlaying")
        }

        override fun onPlayWhenReadyChanged(playWhenReady: Boolean, reason: Int) {
            if (reason == Player.PLAY_WHEN_READY_CHANGE_REASON_END_OF_MEDIA_ITEM) setSleep(null)
        }

        override fun onPlayerError(e: PlaybackException) {
            log("gave up: ${e.errorCodeName}")
            // Without a connection the next song would fail too
            if (StreamLinks.isConnectionProblem(e)) {
                error = "No connection"
                return
            }
            error = "Couldn't play \"${player.mediaMetadata.title}\""
            if (skippedInARow >= MAX_SKIPS || !player.hasNextMediaItem()) return
            skippedInARow++
            player.seekToNextMediaItem()
            player.prepare()
        }

        override fun onEvents(p: Player, events: Player.Events) {
            val queueChanged = events.contains(Player.EVENT_TIMELINE_CHANGED) && queueIds() != lastQueueIds
            if (queueChanged) lastQueueIds = queueIds()
            if (queueChanged || events.contains(Player.EVENT_MEDIA_ITEM_TRANSITION)) scheduleRadio()
            onChange?.invoke(queueChanged)
        }
    }

    // Timeline events also fire when a song's length becomes known, which is not a queue change
    private var lastQueueIds = emptyList<String>()
    private fun queueIds(): List<String> {
        val timeline: Timeline = player.currentTimeline
        val window = Timeline.Window()
        return (0 until timeline.windowCount).map { timeline.getWindow(it, window).mediaItem.mediaId }
    }

    private fun log(event: String) {
        Log.i(
            StreamLinks.TAG,
            "$event | #${player.currentMediaItemIndex}/${player.mediaItemCount} ${player.mediaMetadata.title} " +
                "at ${player.currentPosition / 1000}s buffered ${player.totalBufferedDuration / 1000}s"
        )
    }

    companion object {
        private const val MAX_SKIPS = 3

        /** Set while the service runs. The activity lives in the same process. */
        var instance: PlaybackService? = null
            private set

        private val MediaItem.track get() = localConfiguration?.tag as? JSONObject

        private fun JSONArray.toMediaItems() = (0 until length()).map { getJSONObject(it).toMediaItem() }

        private fun JSONObject.toMediaItem(): MediaItem {
            val source = getString("source")
            val id = getString("id")
            return MediaItem.Builder()
                .setMediaId("$source:$id")
                .setUri(Uri.Builder().scheme(StreamLinks.SCHEME).authority(source).appendPath(id).build())
                .setTag(this)
                .setMediaMetadata(
                    MediaMetadata.Builder()
                        .setTitle(optString("title"))
                        .setArtist(optString("artist"))
                        .setAlbumTitle(optString("album"))
                        .setArtworkUri(optString("image").takeIf { it.isNotBlank() }?.let(Uri::parse))
                        .setIsPlayable(true)
                        .setIsBrowsable(false)
                        .build()
                )
                .build()
        }
    }
}
