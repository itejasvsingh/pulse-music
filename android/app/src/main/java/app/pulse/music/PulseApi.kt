package app.pulse.music

import android.net.Uri
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import org.json.JSONException
import org.json.JSONObject

/** The server answered, but not with something playable. Unlike a dropped connection, waiting won't help. */
class ApiException(message: String) : IOException(message)

/** Blocking calls to the Pulse web API. Never call from the main thread. */
object PulseApi {

    /** Playable links in the order they should be tried. */
    fun streamLinks(source: String, id: String, quality: String, viaBackupServer: Boolean): List<String> {
        val params = mutableListOf("id" to id, "source" to source, "quality" to quality)
        if (viaBackupServer) params += "provider" to "render"
        val json = get("/api/music/stream", *params.toTypedArray())
        val links = listOf(json.optString("directUrl"), json.optString("url"))
            .filter { it.isNotBlank() }
            .map { URL(URL(BuildConfig.BASE_URL), it).toString() }
        if (links.isEmpty()) throw ApiException("No link for $source:$id")
        return links
    }

    /** Songs similar to [track], for carrying on when the queue runs out. */
    fun related(track: JSONObject): List<JSONObject> {
        val tracks = get(
            "/api/music/related",
            "id" to track.getString("id"),
            "source" to track.getString("source"),
            "title" to track.optString("title"),
            "artist" to track.optString("artist")
        ).optJSONArray("tracks") ?: return emptyList()
        return (0 until tracks.length()).map(tracks::getJSONObject)
    }

    private fun get(path: String, vararg params: Pair<String, String>): JSONObject {
        val uri = Uri.parse(BuildConfig.BASE_URL + path).buildUpon()
        params.forEach { (key, value) -> uri.appendQueryParameter(key, value) }
        val connection = URL(uri.build().toString()).openConnection() as HttpURLConnection
        try {
            connection.connectTimeout = 10_000
            // The server can spend 10s converting a song and longer waking the backup server
            connection.readTimeout = 45_000
            val code = connection.responseCode
            if (code !in 200..299) throw ApiException("$path returned HTTP $code")
            return JSONObject(connection.inputStream.bufferedReader().use { it.readText() })
        } catch (e: JSONException) {
            throw ApiException("$path returned an unreadable answer: ${e.message}")
        } finally {
            connection.disconnect()
        }
    }
}
