package app.pulse.music

import android.app.Activity
import android.app.AlertDialog
import android.content.ActivityNotFoundException
import android.content.Intent
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.text.format.Formatter
import android.util.Log
import android.widget.FrameLayout
import android.widget.ProgressBar
import android.widget.Toast
import androidx.core.content.FileProvider
import java.io.File
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import java.util.concurrent.Executors
import org.json.JSONObject

/**
 * Offers new versions of the app itself. The screens update with the website and don't need this.
 *
 * The website's /android/latest.json names the newest version, where to download it and its
 * SHA-256. Android then asks the user to confirm, and refuses anything signed with another key.
 */
class Updater(private val activity: Activity) {

    private class Release(json: JSONObject) {
        val versionCode = json.getInt("versionCode")
        val versionName: String = json.getString("versionName")
        val url: String = json.getString("url")
        val sha256: String = json.getString("sha256")
        val size = json.getLong("size")
        val notes: String = json.optString("notes")
    }

    private val main = Handler(Looper.getMainLooper())
    private val background = Executors.newSingleThreadExecutor()
    private val settings = activity.getSharedPreferences("updates", Activity.MODE_PRIVATE)
    private val file = File(activity.cacheDir, "update/pulse.apk")
    private var checkedAt = 0L
    private var dialog: AlertDialog? = null
    @Volatile private var cancelled = false

    /** Call whenever the app is opened. Asks the website at most every few hours. */
    fun check() {
        val now = SystemClock.elapsedRealtime()
        if (checkedAt == 0L || now - checkedAt >= CHECK_EVERY_MS) check(asked = false)
    }

    /** The user asked, so always answer, even about a version they chose to install later. */
    fun checkNow() = check(asked = true)

    private fun check(asked: Boolean) {
        if (dialog != null) return
        checkedAt = SystemClock.elapsedRealtime()
        background.execute {
            try {
                val release = Release(JSONObject(open("${BuildConfig.BASE_URL}/android/latest.json").use {
                    it.inputStream.bufferedReader().readText()
                }))
                val snoozed = settings.getInt("snoozedVersion", 0) == release.versionCode &&
                    System.currentTimeMillis() < settings.getLong("snoozedUntil", 0)
                val newer = release.versionCode > BuildConfig.VERSION_CODE
                if (newer && (asked || !snoozed)) {
                    onScreen { offer(release) }
                } else if (asked) {
                    onScreen { tell(R.string.update_none) }
                }
            } catch (e: Exception) {
                // Offline, for example. Try again the next time the app is opened.
                Log.i(TAG, "update check failed: $e")
                checkedAt = 0
                if (asked) onScreen { tell(R.string.update_unknown) }
            }
        }
    }

    fun close() {
        cancelled = true
        dialog?.dismiss()
        dialog = null
        background.shutdownNow()
    }

    private fun tell(text: Int) = Toast.makeText(activity, text, Toast.LENGTH_LONG).show()

    private fun offer(release: Release) {
        val size = Formatter.formatShortFileSize(activity, release.size)
        val details = activity.getString(R.string.update_details, release.versionName, size)
        show(
            AlertDialog.Builder(activity)
                .setTitle(R.string.update_title)
                .setMessage(listOf(details, release.notes).filter { it.isNotBlank() }.joinToString("\n\n"))
                .setPositiveButton(R.string.update_now) { _, _ -> download(release) }
                .setNegativeButton(R.string.update_later) { _, _ ->
                    settings.edit()
                        .putInt("snoozedVersion", release.versionCode)
                        .putLong("snoozedUntil", System.currentTimeMillis() + SNOOZE_MS)
                        .apply()
                }
        )
    }

    private fun download(release: Release) {
        cancelled = false
        val bar = ProgressBar(activity, null, android.R.attr.progressBarStyleHorizontal).apply { max = 100 }
        val margin = (24 * activity.resources.displayMetrics.density).toInt()
        val content = FrameLayout(activity).apply {
            setPadding(margin, margin, margin, 0)
            addView(bar)
        }
        show(
            AlertDialog.Builder(activity)
                .setTitle(R.string.update_downloading)
                .setView(content)
                .setCancelable(false)
                .setNegativeButton(android.R.string.cancel) { _, _ -> cancelled = true }
        )
        background.execute {
            try {
                fetch(release) { percent -> main.post { bar.progress = percent } }
                if (!cancelled) onScreen { install() }
            } catch (e: Exception) {
                Log.w(TAG, "update failed", e)
                file.delete()
                if (!cancelled) onScreen { failed(release) }
            }
        }
    }

    /** Leaves a complete, checked file or throws. */
    private fun fetch(release: Release, onProgress: (Int) -> Unit) {
        file.parentFile!!.mkdirs()
        val digest = MessageDigest.getInstance("SHA-256")
        var received = 0L
        open(release.url).use { connection ->
            file.outputStream().use { output ->
                val buffer = ByteArray(64 * 1024)
                while (true) {
                    val count = connection.inputStream.read(buffer)
                    if (count < 0) break
                    if (cancelled) throw IOException("cancelled")
                    received += count
                    if (received > release.size) throw IOException("larger than announced")
                    output.write(buffer, 0, count)
                    digest.update(buffer, 0, count)
                    onProgress((received * 100 / release.size).toInt())
                }
            }
        }
        val actual = digest.digest().joinToString("") { "%02x".format(it) }
        if (!actual.equals(release.sha256, ignoreCase = true)) throw IOException("wrong checksum $actual")
    }

    private fun install() {
        dismiss()
        val uri = FileProvider.getUriForFile(activity, "${activity.packageName}.updates", file)
        // Android's own installer: it asks for permission if needed and shows "Open" at the end
        val intent = Intent(Intent.ACTION_VIEW)
            .setDataAndType(uri, "application/vnd.android.package-archive")
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        try {
            activity.startActivity(intent)
        } catch (e: ActivityNotFoundException) {
            tell(R.string.update_failed)
        }
    }

    private fun failed(release: Release) = show(
        AlertDialog.Builder(activity)
            .setTitle(R.string.update_failed)
            .setMessage(R.string.update_failed_details)
            .setPositiveButton(R.string.retry) { _, _ -> download(release) }
            .setNegativeButton(R.string.update_later, null)
    )

    private fun show(builder: AlertDialog.Builder) {
        dismiss()
        val shown = builder.create()
        dialog = shown
        shown.setOnDismissListener { if (dialog === shown) dialog = null }
        shown.show()
    }

    private fun dismiss() {
        dialog?.dismiss()
        dialog = null
    }

    private fun onScreen(work: () -> Unit) {
        main.post { if (!activity.isFinishing && !activity.isDestroyed) work() }
    }

    private fun open(url: String): HttpURLConnection {
        val connection = URL(url).openConnection() as HttpURLConnection
        connection.connectTimeout = 15_000
        connection.readTimeout = 30_000
        connection.useCaches = false
        if (connection.responseCode != 200) {
            connection.disconnect()
            throw IOException("HTTP ${connection.responseCode} from $url")
        }
        return connection
    }

    private inline fun <T> HttpURLConnection.use(work: (HttpURLConnection) -> T): T =
        try {
            work(this)
        } finally {
            disconnect()
        }

    private companion object {
        const val TAG = "PulseUpdater"
        const val CHECK_EVERY_MS = 6 * 60 * 60 * 1000L
        const val SNOOZE_MS = 24 * 60 * 60 * 1000L
    }
}
