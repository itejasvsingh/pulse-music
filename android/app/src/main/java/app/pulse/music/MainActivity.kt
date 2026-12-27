package app.pulse.music

import android.annotation.SuppressLint
import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.ComponentName
import android.content.ContentValues
import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.os.Handler
import android.os.Looper
import android.provider.MediaStore
import android.util.Base64
import android.util.Log
import android.view.Gravity
import android.view.View
import android.view.WindowInsets
import android.view.WindowInsetsController
import android.webkit.RenderProcessGoneDetail
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import android.window.OnBackInvokedDispatcher
import androidx.media3.session.MediaController
import androidx.media3.session.SessionToken
import androidx.webkit.JavaScriptReplyProxy
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import com.google.common.util.concurrent.ListenableFuture
import java.io.File
import java.util.concurrent.Executors
import org.json.JSONArray
import org.json.JSONObject

/** Shows the Pulse website and passes its commands to [PlaybackService], which does all the playing. */
class MainActivity : Activity() {

    private val main = Handler(Looper.getMainLooper())
    private val files = Executors.newSingleThreadExecutor()
    private lateinit var offline: OfflineSongs
    private lateinit var frame: FrameLayout
    private lateinit var web: WebView
    private var problem: View? = null
    private var connection: ListenableFuture<MediaController>? = null
    private var page: JavaScriptReplyProxy? = null
    private val waiting = mutableListOf<JSONObject>()
    private var fileChooser: ValueCallback<Array<Uri>>? = null
    private lateinit var updater: Updater

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        offline = OfflineSongs(this)
        updater = Updater(this)
        frame = FrameLayout(this)
        setContentView(frame)
        keepClearOfSystemBars(frame)
        handleBack()
        openPage()

        // Being connected keeps the service alive while the app is open
        val token = SessionToken(this, ComponentName(this, PlaybackService::class.java))
        val future = MediaController.Builder(this, token).buildAsync()
        connection = future
        future.addListener({
            val service = PlaybackService.instance
            if (isDestroyed || service == null) return@addListener
            service.onChange = { queueChanged -> send(service.snapshot(queueChanged)) }
            waiting.toList().also { waiting.clear() }.forEach(::handle)
        }, { main.post(it) })
    }

    override fun onStart() {
        super.onStart()
        web.onResume()
        // Catch up on everything that happened while locked
        PlaybackService.instance?.let { send(it.snapshot(withQueue = true)) }
        main.post(tick)
        updater.check()
    }

    override fun onStop() {
        main.removeCallbacks(tick)
        web.onPause()
        super.onStop()
    }

    override fun onDestroy() {
        PlaybackService.instance?.onChange = null
        connection?.let(MediaController::releaseFuture)
        main.removeCallbacksAndMessages(null)
        files.shutdown()
        updater.close()
        web.destroy()
        super.onDestroy()
    }

    private val tick = object : Runnable {
        override fun run() {
            PlaybackService.instance?.let { send(it.snapshot(withQueue = false)) }
            main.postDelayed(this, 500)
        }
    }

    // The web page

    @SuppressLint("SetJavaScriptEnabled") // It is our own site, and links elsewhere open in the browser
    private fun openPage() {
        web = WebView(this)
        web.setBackgroundColor(getColor(R.color.background))
        web.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            userAgentString += " PulseApp/${BuildConfig.VERSION_CODE}"
        }
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG)
        web.webViewClient = client
        web.webChromeClient = chrome
        if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            // Only our own address gets the bridge, never pages embedded in it
            WebViewCompat.addWebMessageListener(web, "PulseNative", setOf(BuildConfig.BASE_URL)) { _, message, _, isMainFrame, reply ->
                if (!isMainFrame) return@addWebMessageListener
                page = reply
                message.data?.let { handle(JSONObject(it)) }
            }
        }
        frame.addView(web, FrameLayout.LayoutParams(MATCH, MATCH))
        // The page has its own pull to refresh; stretching would drag the bottom bar along
        web.overScrollMode = View.OVER_SCROLL_NEVER
        web.loadUrl(BuildConfig.BASE_URL)
    }

    private val client = object : WebViewClient() {
        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
            if (request.url.toString().startsWith("${BuildConfig.BASE_URL}/")) return false
            if (!request.isForMainFrame) return false
            try {
                startActivity(Intent(Intent.ACTION_VIEW, request.url))
            } catch (e: ActivityNotFoundException) {
                Log.w(StreamLinks.TAG, "nothing opens ${request.url}", e)
            }
            return true
        }

        override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
            if (request.isForMainFrame) showProblem()
        }

        // Without this Android closes the whole app, and the music with it
        override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
            Log.w(StreamLinks.TAG, "web page process gone, crashed=${detail.didCrash()}")
            page = null
            frame.removeView(view)
            view.destroy()
            openPage()
            return true
        }
    }

    private val chrome = object : WebChromeClient() {
        override fun onShowFileChooser(
            view: WebView,
            callback: ValueCallback<Array<Uri>>,
            params: FileChooserParams
        ): Boolean {
            fileChooser?.onReceiveValue(null)
            fileChooser = callback
            return try {
                @Suppress("DEPRECATION")
                startActivityForResult(params.createIntent(), PICK_FILE)
                true
            } catch (e: ActivityNotFoundException) {
                fileChooser = null
                false
            }
        }
    }

    @Deprecated("Deprecated in Java")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        if (requestCode != PICK_FILE) return
        fileChooser?.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(resultCode, data))
        fileChooser = null
    }

    private fun showProblem() {
        if (problem != null) return
        problem = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setBackgroundColor(getColor(R.color.background))
            addView(TextView(context).apply {
                setText(R.string.offline_message)
                gravity = Gravity.CENTER
                setPadding(48, 48, 48, 48)
            })
            addView(Button(context).apply {
                setText(R.string.retry)
                setOnClickListener {
                    frame.removeView(problem)
                    problem = null
                    web.loadUrl(BuildConfig.BASE_URL)
                }
            }, LinearLayout.LayoutParams(WRAP, WRAP))
        }
        frame.addView(problem, FrameLayout.LayoutParams(MATCH, MATCH))
    }

    // Messages

    private fun send(message: JSONObject) {
        page?.postMessage(message.toString())
    }

    private fun handle(message: JSONObject) {
        val service = PlaybackService.instance
        if (service == null) {
            waiting += message
            return
        }
        when (message.getString("type")) {
            "hello" -> send(service.snapshot(withQueue = true).put("reply", message.getInt("request")))
            "play" -> service.play(
                message.getJSONArray("queue"),
                message.getInt("index"),
                (message.optDouble("position", 0.0) * 1000).toLong(),
                message.getInt("revision")
            )
            "edit" -> service.edit(
                message.getJSONArray("queue"), message.getInt("index"), message.getInt("revision")
            )
            "options" -> service.setOptions(message)
            "check-update" -> updater.checkNow()
            "bars" -> setBars(Color.parseColor(message.getString("color")), message.getBoolean("dark"))
            "resume" -> service.resume()
            "pause" -> service.pause()
            "next" -> service.next()
            "previous" -> service.previous()
            "seek" -> service.seekTo((message.getDouble("position") * 1000).toLong())
            "offline-list" -> inBackground(message) { it.put("ids", JSONArray(offline.ids())) }
            "offline-begin" -> inBackground(message) { offline.begin(message.getString("id")) }
            "offline-chunk" -> inBackground(message) {
                offline.append(message.getString("id"), Base64.decode(message.getString("data"), Base64.DEFAULT))
            }
            "offline-finish" -> inBackground(message) { offline.finish(message.getString("id")) }
            "offline-delete" -> inBackground(message) { offline.delete(message.getString("id")) }
            "save-file" -> inBackground(message) { saveFile(message) }
        }
    }

    private fun inBackground(message: JSONObject, work: (JSONObject) -> Unit) {
        files.execute {
            val reply = JSONObject().put("type", "reply").put("reply", message.getInt("request"))
            try {
                work(reply)
                reply.put("ok", true)
            } catch (e: Exception) {
                Log.w(StreamLinks.TAG, "${message.getString("type")} failed", e)
                reply.put("ok", false)
            }
            main.post { if (!isDestroyed) send(reply) }
        }
    }

    private fun saveFile(message: JSONObject) {
        val name = message.getString("name")
        val saved = runCatching {
            val bytes = Base64.decode(message.getString("data"), Base64.DEFAULT)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                val details = ContentValues().apply {
                    put(MediaStore.Downloads.DISPLAY_NAME, name)
                    put(MediaStore.Downloads.MIME_TYPE, message.getString("mime"))
                }
                val uri = contentResolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, details)!!
                contentResolver.openOutputStream(uri)!!.use { it.write(bytes) }
            } else {
                File(getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS), File(name).name).writeBytes(bytes)
            }
        }
        main.post {
            val text = if (saved.isSuccess) R.string.saved else R.string.save_failed
            Toast.makeText(this, getString(text, name), Toast.LENGTH_LONG).show()
        }
        saved.getOrThrow()
    }

    // System bars and Back

    /** The page stops short of the system bars, so the area behind them has to match its colour. */
    private fun setBars(color: Int, dark: Boolean) {
        frame.setBackgroundColor(color)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            val light = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS or
                WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS
            window.insetsController?.setSystemBarsAppearance(if (dark) 0 else light, light)
        } else {
            @Suppress("DEPRECATION")
            window.apply {
                statusBarColor = color
                navigationBarColor = color
                decorView.systemUiVisibility =
                    if (dark) 0 else View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR or View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR
            }
        }
    }

    private fun handleBack() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            onBackInvokedDispatcher.registerOnBackInvokedCallback(
                OnBackInvokedDispatcher.PRIORITY_DEFAULT, ::goBack
            )
        }
    }

    @SuppressLint("GestureBackNavigation") // Android 12 and older; newer versions use the callback above
    @Deprecated("Deprecated in Java")
    override fun onBackPressed() = goBack()

    private fun goBack() {
        if (web.canGoBack()) web.goBack() else moveTaskToBack(true)
    }

    private fun keepClearOfSystemBars(root: View) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) {
            root.fitsSystemWindows = true
            return
        }
        root.setOnApplyWindowInsetsListener { view, insets ->
            val bars = insets.getInsets(
                WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout() or WindowInsets.Type.ime()
            )
            view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
            WindowInsets.CONSUMED
        }
    }

    private companion object {
        const val PICK_FILE = 1
        const val MATCH = FrameLayout.LayoutParams.MATCH_PARENT
        const val WRAP = FrameLayout.LayoutParams.WRAP_CONTENT
    }
}
