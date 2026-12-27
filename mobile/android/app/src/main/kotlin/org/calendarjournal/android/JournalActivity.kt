package org.calendarjournal.android

import android.Manifest
import android.app.LocaleManager
import android.content.Context
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.os.Build
import android.os.LocaleList
import android.view.View
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel
import io.flutter.plugin.common.StandardMessageCodec
import io.flutter.plugin.platform.PlatformView
import io.flutter.plugin.platform.PlatformViewFactory
import java.io.ByteArrayInputStream

open class JournalActivity : FlutterActivity() {
    private companion object {
        const val PHOTO_LOCATION_REQUEST = 6701
    }

    private var photoPermission: MethodChannel.Result? = null
    private var languageChannel: MethodChannel? = null

    private fun primarySystemLanguage(): String? {
        // The Activity's resource configuration may promote a supported
        // secondary language. Read the user's system order instead.
        val locales = if (Build.VERSION.SDK_INT >= 33) {
            getSystemService(LocaleManager::class.java)?.systemLocales ?: LocaleList.getDefault()
        } else {
            LocaleList.getDefault()
        }
        return locales[0]?.language
    }

    override fun onConfigurationChanged(newConfig: Configuration) {
        super.onConfigurationChanged(newConfig)
        languageChannel?.invokeMethod("primaryChanged", primarySystemLanguage())
    }

    // Android 14+ can grant limited photo access. Only open URIs chosen by the user.
    private fun canReadPhotoLocation(): Boolean =
        Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q &&
            (checkSelfPermission(Manifest.permission.ACCESS_MEDIA_LOCATION) == PackageManager.PERMISSION_GRANTED ||
                (Build.VERSION.SDK_INT >= 34 &&
                    checkSelfPermission(Manifest.permission.READ_MEDIA_VISUAL_USER_SELECTED) == PackageManager.PERMISSION_GRANTED))

    override fun onRequestPermissionsResult(
        requestCode: Int,
        permissions: Array<out String>,
        grantResults: IntArray
    ) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode == PHOTO_LOCATION_REQUEST) {
            photoPermission?.success(canReadPhotoLocation())
            photoPermission = null
        }
    }

    override fun configureFlutterEngine(engine: FlutterEngine) {
        super.configureFlutterEngine(engine)
        languageChannel = MethodChannel(engine.dartExecutor.binaryMessenger, "journal/language").apply {
            setMethodCallHandler { call, result ->
                when (call.method) {
                    "primary" -> result.success(primarySystemLanguage())
                    else -> result.notImplemented()
                }
            }
        }
        MethodChannel(engine.dartExecutor.binaryMessenger, "journal/photo").setMethodCallHandler { call, result ->
            when {
                call.method != "requestMediaLocation" -> result.notImplemented()
                Build.VERSION.SDK_INT < Build.VERSION_CODES.Q -> result.success(false)
                canReadPhotoLocation() -> result.success(true)
                photoPermission != null -> result.success(false)
                else -> {
                    photoPermission = result
                    requestPermissions(arrayOf(Manifest.permission.ACCESS_MEDIA_LOCATION), PHOTO_LOCATION_REQUEST)
                }
            }
        }
        engine.platformViewsController.registry.registerViewFactory(
            "journal/trip-map",
            object : PlatformViewFactory(StandardMessageCodec.INSTANCE) {
                override fun create(context: Context, viewId: Int, args: Any?): PlatformView {
                    val params = args as Map<*, *>
                    val language = if (params["lang"] == "zh") "zh" else "en"
                    return TripMap(context, params["tracks"] as ByteArray, language)
                }
            }
        )
    }
}

// The authenticated client fetches the document. Never pass the journal cookie
// to WebView or let a map navigate back to the server.
private class TripMap(context: Context, tracks: ByteArray, language: String) : PlatformView {
    private val page = "https://map.invalid/?lang=$language"
    private val tiles = setOf("tile.openstreetmap.org", "cyberjapandata.gsi.go.jp")
    private val web = WebView(context).apply {
        settings.allowFileAccess = false
        settings.allowContentAccess = false
        // Only Leaflet handles pinch zoom. WebView quick-scale otherwise also
        // interprets a tap followed by a one-finger vertical drag as zoom.
        settings.setSupportZoom(false)
        settings.builtInZoomControls = false
        settings.javaScriptEnabled = true
        settings.userAgentString += " CalendarJournal/Android"
        webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest) = true

            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
                val url = request.url
                if (request.isForMainFrame && url.toString() == page) {
                    val csp = "sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline'; " +
                        "style-src 'unsafe-inline'; img-src data: https://tile.openstreetmap.org https://cyberjapandata.gsi.go.jp"
                    val template = context.assets.open("trip-map.html").bufferedReader().use { it.readText() }
                    val html = template.replace("{{tracks}}", tracks.toString(Charsets.UTF_8)).toByteArray()
                    return WebResourceResponse("text/html", "utf-8", 200, "OK",
                        mapOf("Content-Security-Policy" to csp, "Cache-Control" to "no-store"),
                        ByteArrayInputStream(html))
                }
                if (!request.isForMainFrame && url.scheme == "https" && url.host in tiles) return null
                return WebResourceResponse("text/plain", "utf-8", 403, "Blocked", emptyMap(), null)
            }
        }
        addOnLayoutChangeListener(object : View.OnLayoutChangeListener {
            override fun onLayoutChange(v: View, l: Int, t: Int, r: Int, b: Int,
                                        oldL: Int, oldT: Int, oldR: Int, oldB: Int) {
                if (r <= l || b <= t) return
                v.removeOnLayoutChangeListener(this)
                loadUrl(page)
            }
        })
    }
    override fun getView() = web
    override fun dispose() {
        web.stopLoading()
        web.destroy()
    }
}
