package app.pulse.music

import android.content.Context
import android.net.Uri
import java.io.File

/** Copies of the songs downloaded in Pulse, stored where the player can read them without the web page. */
class OfflineSongs(context: Context) {
    private val dir = File(context.filesDir, "offline").apply { mkdirs() }

    fun find(id: String): File? = file(id).takeIf { it.exists() }

    fun ids(): List<String> =
        dir.list().orEmpty().filterNot { it.endsWith(PARTIAL) }.map(Uri::decode)

    fun begin(id: String) {
        partial(id).delete()
    }

    fun append(id: String, bytes: ByteArray) = partial(id).appendBytes(bytes)

    fun finish(id: String): Boolean = partial(id).renameTo(file(id))

    fun delete(id: String) {
        file(id).delete()
        partial(id).delete()
    }

    // Encoding also stops an id such as "../x" from leaving the folder
    private fun name(id: String) = Uri.encode(id).replace(".", "%2E")
    private fun file(id: String) = File(dir, name(id))
    private fun partial(id: String) = File(dir, name(id) + PARTIAL)

    private companion object {
        const val PARTIAL = ".part"
    }
}
