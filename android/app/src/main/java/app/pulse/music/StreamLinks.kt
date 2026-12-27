package app.pulse.music

import android.net.Uri
import android.os.SystemClock
import android.util.Log
import androidx.annotation.OptIn
import androidx.media3.common.C
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DataSpec
import androidx.media3.datasource.HttpDataSource
import androidx.media3.datasource.ResolvingDataSource
import androidx.media3.exoplayer.upstream.DefaultLoadErrorHandlingPolicy
import androidx.media3.exoplayer.upstream.LoadErrorHandlingPolicy.LoadErrorInfo
import java.util.concurrent.ConcurrentHashMap

/**
 * Turns the permanent address of a song (pulse://youtube/<id>) into a temporary stream link at the
 * moment the player needs bytes. When a link stops working the player retries the same address from
 * the same position, and gets the next link to try.
 */
@OptIn(UnstableApi::class)
class StreamLinks(private val offline: OfflineSongs) : ResolvingDataSource.Resolver {

    @Volatile
    var quality = "160kbps"

    private class Song {
        var links: List<String>? = null
        var failures = 0
        var lastFailureAt = 0L
    }

    private val songs = ConcurrentHashMap<Uri, Song>()

    // Called on the player's loading threads for every open, including seeks and reconnects
    override fun resolveDataSpec(dataSpec: DataSpec): DataSpec {
        val uri = dataSpec.uri
        if (uri.scheme != SCHEME) return dataSpec
        offline.find(uri.lastPathSegment!!)?.let { return dataSpec.withUri(Uri.fromFile(it)) }
        val song = songs.getOrPut(uri) { Song() }
        synchronized(song) {
            val source = uri.authority!!
            val links = song.links ?: PulseApi.streamLinks(
                source,
                uri.lastPathSegment!!,
                quality,
                viaBackupServer = song.failures >= BACKUP_SERVER_AFTER && source == "youtube"
            ).also {
                Log.i(TAG, "link fetched $uri failures=${song.failures}")
                song.links = it
            }
            // First failure: the link probably expired, so use the fresh direct one. Then the relay.
            val link = if (song.failures >= RELAY_AFTER) links.last() else links.first()
            return dataSpec.withUri(Uri.parse(link))
        }
    }

    /** Returns false once every way of getting this song has been tried. */
    private fun onLinkFailed(uri: Uri): Boolean {
        val song = songs[uri] ?: return false
        synchronized(song) {
            val now = SystemClock.elapsedRealtime()
            // Working for a while in between means this is a new expiry, not the same failure again
            if (now - song.lastFailureAt > NEW_FAILURE_AFTER_MS) song.failures = 0
            song.lastFailureAt = now
            song.failures++
            song.links = null
            return song.failures < MAX_FAILURES
        }
    }

    /** Lets a song that failed be tried again when the user picks it. Working links are kept. */
    fun forgetFailures() = songs.values.removeIf { it.failures > 0 }

    val retryPolicy = object : DefaultLoadErrorHandlingPolicy() {
        override fun getRetryDelayMsFor(info: LoadErrorInfo): Long {
            val error = info.exception
            val uri = info.loadEventInfo.dataSpec.uri
            Log.w(TAG, "load error #${info.errorCount} $uri: $error")
            val refused = error is ApiException || error is HttpDataSource.InvalidResponseCodeException
            return when {
                refused -> if (onLinkFailed(uri)) 500 else C.TIME_UNSET
                isConnectionProblem(error) ->
                    if (info.errorCount <= MAX_CONNECTION_RETRIES) {
                        (info.errorCount * 1000L).coerceAtMost(5000)
                    } else {
                        C.TIME_UNSET
                    }
                else -> super.getRetryDelayMsFor(info)
            }
        }

        // Keep waiting for the connection instead of stopping while there is still a retry left
        override fun getMinimumLoadableRetryCount(dataType: Int) = Int.MAX_VALUE
    }

    companion object {
        const val TAG = "PulsePlayer"
        const val SCHEME = "pulse"
        private const val RELAY_AFTER = 2
        private const val BACKUP_SERVER_AFTER = 3
        private const val MAX_FAILURES = 5
        private const val NEW_FAILURE_AFTER_MS = 30_000L
        private const val MAX_CONNECTION_RETRIES = 120 // about 10 minutes

        fun isConnectionProblem(error: Throwable?): Boolean =
            generateSequence(error) { it.cause }.any {
                it is java.net.UnknownHostException ||
                    it is java.net.SocketException ||
                    it is java.net.SocketTimeoutException ||
                    it is java.net.ProtocolException ||
                    it is javax.net.ssl.SSLException
            }
    }
}
