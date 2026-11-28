package com.livestage.app

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaRecorder
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.view.View
import android.view.WindowInsetsController
import android.view.WindowManager
import android.webkit.JavascriptInterface
import android.webkit.PermissionRequest
import android.webkit.WebChromeClient
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicLong
import kotlin.math.sqrt

class MainActivity : Activity() {
    private lateinit var webView: WebView
    private val ioPool = Executors.newCachedThreadPool()
    private val tunerSessionId = AtomicLong(0L)
    @Volatile private var audioRecord: AudioRecord? = null

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)

        webView = WebView(this)
        webView.setBackgroundColor(Color.parseColor("#08090e"))
        setContentView(webView)
        applySystemBars(false)

        val ws = webView.settings
        ws.javaScriptEnabled = true
        ws.domStorageEnabled = true
        ws.textZoom = 100
        ws.allowFileAccess = true
        @Suppress("DEPRECATION")
        ws.allowUniversalAccessFromFileURLs = true
        @Suppress("DEPRECATION")
        ws.allowFileAccessFromFileURLs = true
        ws.mixedContentMode = WebSettings.MIXED_CONTENT_ALWAYS_ALLOW
        ws.mediaPlaybackRequiresUserGesture = false

        webView.webViewClient = WebViewClient()
        webView.webChromeClient = object : WebChromeClient() {
            override fun onPermissionRequest(request: PermissionRequest?) {
                runOnUiThread { request?.grant(request.resources) }
            }
        }
        webView.addJavascriptInterface(JsBridge(), "LiveStageAndroid")
        loadEntry()
    }

    private fun currentVersionCode(): Long {
        val pi = packageManager.getPackageInfo(packageName, 0)
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) pi.longVersionCode else @Suppress("DEPRECATION") pi.versionCode.toLong()
    }

    private fun currentVersionName(): String {
        return packageManager.getPackageInfo(packageName, 0).versionName ?: "1.0.0"
    }

    private fun loadEntry() {
        val prefs = getSharedPreferences("ls_ota", Context.MODE_PRIVATE)
        val vc = currentVersionCode()
        val otaHtml = File(filesDir, "www/index.html")
        if (otaHtml.exists() && prefs.getLong("ota_for_vc", -1L) == vc) {
            webView.loadUrl("file://${otaHtml.absolutePath}")
        } else {
            webView.loadUrl("file:///android_asset/www/index.html")
        }
    }

    private fun evalJs(js: String) {
        runOnUiThread { webView.evaluateJavascript(js, null) }
    }

    @Suppress("DEPRECATION")
    private fun applySystemBars(isLight: Boolean) {
        runOnUiThread {
            val bg = if (isLight) Color.parseColor("#eef1f6") else Color.parseColor("#11131b")
            window.statusBarColor = bg
            window.navigationBarColor = if (isLight) Color.parseColor("#eef1f6") else Color.parseColor("#08090e")
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                val flags = if (isLight) {
                    WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS or WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS
                } else 0
                window.insetsController?.setSystemBarsAppearance(
                    flags,
                    WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS or WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS
                )
            } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                var vis = window.decorView.systemUiVisibility
                vis = if (isLight) {
                    vis or View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR or View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR
                } else {
                    vis and View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR.inv() and View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR.inv()
                }
                window.decorView.systemUiVisibility = vis
            }
        }
    }

    @Deprecated("Deprecated in Java")
    @Suppress("DEPRECATION")
    override fun onBackPressed() {
        if (::webView.isInitialized) {
            webView.evaluateJavascript("window.__handleBackPress ? window.__handleBackPress() : 'exit';") { res ->
                val clean = res?.trim()?.trim('"') ?: "exit"
                if (clean == "exit") {
                    super.onBackPressed()
                }
            }
        } else {
            super.onBackPressed()
        }
    }

    override fun onPause() {
        super.onPause()
        stopNativeTunerInternal()
    }

    override fun onDestroy() {
        stopNativeTunerInternal()
        super.onDestroy()
    }

    private fun stopNativeTunerInternal() {
        tunerSessionId.incrementAndGet()
        try { audioRecord?.stop() } catch (_: Exception) {}
        try { audioRecord?.release() } catch (_: Exception) {}
        audioRecord = null
    }

    @SuppressLint("MissingPermission")
    private fun startNativeTunerInternal() {
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(arrayOf(Manifest.permission.RECORD_AUDIO), 401)
            return
        }
        stopNativeTunerInternal()
        val sid = tunerSessionId.incrementAndGet()
        ioPool.execute {
            val sr = 44100
            val winSize = 4096
            val hop = 1024
            val minBuf = AudioRecord.getMinBufferSize(sr, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT)
            val srcType = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) MediaRecorder.AudioSource.UNPROCESSED else MediaRecorder.AudioSource.MIC
            val rec = try {
                AudioRecord(srcType, sr, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT, maxOf(minBuf, winSize * 2))
            } catch (_: Exception) {
                AudioRecord(MediaRecorder.AudioSource.MIC, sr, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT, maxOf(minBuf, winSize * 2))
            }
            if (rec.state != AudioRecord.STATE_INITIALIZED) { rec.release(); return@execute }
            audioRecord = rec
            try {
                rec.startRecording()
                val ring = FloatArray(winSize)
                val tmp = ShortArray(hop)
                var filled = 0
                while (tunerSessionId.get() == sid) {
                    val n = rec.read(tmp, 0, hop)
                    if (n <= 0) continue
                    if (filled < winSize) {
                        val copy = minOf(n, winSize - filled)
                        for (i in 0 until copy) ring[filled + i] = tmp[i] / 32768f
                        filled += copy
                        if (filled < winSize) continue
                    } else {
                        System.arraycopy(ring, n, ring, 0, winSize - n)
                        for (i in 0 until n) ring[winSize - n + i] = tmp[i] / 32768f
                    }
                    var sumSq = 0.0
                    for (v in ring) sumSq += v * v
                    val rms = sqrt(sumSq / winSize)
                    val freq = if (rms > 0.008) detectYin(ring, sr) else 0.0
                    evalJs("window.__onNativeTunerPitch && window.__onNativeTunerPitch(${"%.2f".format(java.util.Locale.US, freq)});")
                }
            } catch (_: Exception) {
            } finally {
                if (tunerSessionId.get() == sid) stopNativeTunerInternal()
            }
        }
    }

    private fun detectYin(buf: FloatArray, sr: Int): Double {
        val half = buf.size / 2
        val minTau = sr / 1837
        val maxTau = minOf(half - 1, sr / 26)
        val diff = DoubleArray(maxTau + 1)
        for (tau in 1..maxTau) {
            var s = 0.0
            for (i in 0 until half) {
                val d = buf[i] - buf[i + tau]
                s += d * d
            }
            diff[tau] = s
        }
        val cmnd = DoubleArray(maxTau + 1)
        cmnd[0] = 1.0
        var run = 0.0
        for (tau in 1..maxTau) {
            run += diff[tau]
            cmnd[tau] = if (run > 0) diff[tau] * tau / run else 1.0
        }
        var bestTau = -1
        for (tau in minTau..maxTau) {
            if (cmnd[tau] < 0.14) {
                var t = tau
                while (t + 1 <= maxTau && cmnd[t + 1] < cmnd[t]) t++
                bestTau = t
                break
            }
        }
        if (bestTau <= 0) return 0.0
        return sr.toDouble() / bestTau.toDouble()
    }

    private fun downloadBytes(urlStr: String): ByteArray {
        val conn = (URL(urlStr).openConnection() as HttpURLConnection).apply {
            requestMethod = "GET"
            instanceFollowRedirects = true
            connectTimeout = 8000
            readTimeout = 25000
        }
        try {
            if (conn.responseCode !in 200..299) throw IllegalStateException("HTTP ${conn.responseCode}")
            return conn.inputStream.use { it.readBytes() }
        } finally {
            conn.disconnect()
        }
    }

    inner class JsBridge {
        @JavascriptInterface
        fun setSystemBarTheme(isLight: Boolean) { applySystemBars(isLight) }

        @JavascriptInterface
        fun startNativeTuner() { startNativeTunerInternal() }

        @JavascriptInterface
        fun stopNativeTuner() { stopNativeTunerInternal() }

        @JavascriptInterface
        fun getAppVersionInfo(): String {
            val prefs = getSharedPreferences("ls_ota", Context.MODE_PRIVATE)
            val vc = currentVersionCode()
            val effHash = if (prefs.getLong("ota_for_vc", -1L) == vc) (prefs.getString("ui_hash", "") ?: "") else ""
            return JSONObject().apply {
                put("versionCode", vc)
                put("versionName", currentVersionName())
                put("uiHash", effHash)
            }.toString()
        }

        @JavascriptInterface
        fun otaUpdateUiFromCloud(rawBaseUrl: String, newUiHash: String) {
            ioPool.execute {
                try {
                    val base = rawBaseUrl.trim().trimEnd('/')
                    val files = listOf("index.html", "styles.css", "songbook-engine.js", "cloud-sync.js", "app.js", "icon.svg", "worship-catalog.json")
                    val dir = File(filesDir, "www")
                    if (!dir.exists()) dir.mkdirs()
                    for (fn in files) {
                        val b = downloadBytes("$base/web/$fn")
                        val tmp = File(dir, "$fn.tmp")
                        val dst = File(dir, fn)
                        tmp.writeBytes(b)
                        if (dst.exists()) dst.delete()
                        tmp.renameTo(dst)
                    }
                    getSharedPreferences("ls_ota", Context.MODE_PRIVATE).edit()
                        .putString("ui_hash", newUiHash)
                        .putLong("ota_for_vc", currentVersionCode())
                        .apply()
                    runOnUiThread { loadEntry() }
                } catch (_: Exception) {}
            }
        }

        @JavascriptInterface
        fun otaInstallApkFromUrl(apkUrl: String, newApkHash: String) {
            ioPool.execute {
                try {
                    val bytes = downloadBytes(apkUrl.trim())
                    val out = File(cacheDir, "update.apk")
                    FileOutputStream(out).use { it.write(bytes) }
                    runOnUiThread {
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !packageManager.canRequestPackageInstalls()) {
                            startActivity(Intent(android.provider.Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:$packageName")))
                            return@runOnUiThread
                        }
                        val intent = Intent(Intent.ACTION_VIEW).apply {
                            setDataAndType(ApkFileProvider.UPDATE_URI, "application/vnd.android.package-archive")
                            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                        }
                        startActivity(intent)
                    }
                } catch (_: Exception) {}
            }
        }
    }
}
