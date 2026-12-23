package io.github.lin8x.openpacketlab.oplnative

import android.app.Activity
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.content.FileProvider
import androidx.work.Constraints
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.NetworkType
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import java.io.File
import java.security.MessageDigest
import java.util.concurrent.TimeUnit
import kotlin.math.max

@InvokeArg
class InstallArgs {
    lateinit var path: String
}

@InvokeArg
class ScheduleArgs {
    var minutes: Long = 60
    var wifiOnly: Boolean = false
    var chargingOnly: Boolean = false
}

@InvokeArg
class IconArgs {
    lateinit var id: String
    lateinit var all: List<String>
}

@TauriPlugin
class NativePlugin(private val activity: Activity) : Plugin(activity) {
    companion object {
        @Volatile var instance: NativePlugin? = null
    }

    override fun load(webView: WebView) {
        instance = this
        watchInsets(webView)
    }

    // Safe areas. The app draws edge to edge (MainActivity), under the status bar,
    // navigation bar, camera cutout and keyboard. Older WebViews report no
    // env(safe-area-inset-*) for these, so the page also gets them from here, in CSS
    // pixels: pulled once at startup (OplInsets.get) and pushed on every change.
    // See src/ui/layout.svelte.ts.
    @Volatile private var insetsJson = """{"top":0,"right":0,"bottom":0,"left":0,"keyboard":0}"""

    inner class InsetsBridge {
        @JavascriptInterface
        fun get(): String = insetsJson
    }

    private fun watchInsets(webView: WebView) {
        webView.addJavascriptInterface(InsetsBridge(), "OplInsets")
        ViewCompat.setOnApplyWindowInsetsListener(webView) { view, insets ->
            val d = view.resources.displayMetrics.density
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
            val ime = insets.getInsets(WindowInsetsCompat.Type.ime())
            val keyboard = max(0, ime.bottom - bars.bottom)
            val json = """{"top":${bars.top / d},"right":${bars.right / d},"bottom":${bars.bottom / d},"left":${bars.left / d},"keyboard":${keyboard / d}}"""
            if (json != insetsJson) {
                insetsJson = json
                webView.post { webView.evaluateJavascript("window.__oplInsets && window.__oplInsets($json)", null) }
            }
            // Let the WebView handle them as well, so newer versions keep their own env() values.
            ViewCompat.onApplyWindowInsets(view, insets)
        }
        ViewCompat.requestApplyInsets(webView)
    }

    /** Package name of the app store or tool that installed us ("" if installed from a file). */
    @Command
    fun installSource(invoke: Invoke) {
        val pm = activity.packageManager
        val pkg = activity.packageName
        val source = try {
            if (Build.VERSION.SDK_INT >= 30) pm.getInstallSourceInfo(pkg).installingPackageName
            else @Suppress("DEPRECATION") pm.getInstallerPackageName(pkg)
        } catch (e: Exception) {
            null
        }
        invoke.resolve(JSObject().put("source", source ?: ""))
    }

    /** SHA-256 of the certificate the installed APK is signed with. */
    @Command
    fun signingCert(invoke: Invoke) {
        try {
            val pm = activity.packageManager
            val pkg = activity.packageName
            val cert = if (Build.VERSION.SDK_INT >= 28) {
                pm.getPackageInfo(pkg, PackageManager.GET_SIGNING_CERTIFICATES).signingInfo?.apkContentsSigners?.firstOrNull()
            } else {
                @Suppress("DEPRECATION")
                pm.getPackageInfo(pkg, PackageManager.GET_SIGNATURES).signatures?.firstOrNull()
            }
            val hex = cert?.let { MessageDigest.getInstance("SHA-256").digest(it.toByteArray()).joinToString(":") { b -> "%02X".format(b) } } ?: ""
            invoke.resolve(JSObject().put("sha256", hex))
        } catch (e: Exception) {
            invoke.reject(e.message)
        }
    }

    /** Shows one of the launcher aliases in AndroidManifest.xml and hides the others. */
    @Command
    fun setAppIcon(invoke: Invoke) {
        try {
            val args = invoke.parseArgs(IconArgs::class.java)
            if (args.id !in args.all) return invoke.reject("Unknown icon")
            val base = activity.javaClass.name.substringBeforeLast('.')
            // The new one first, so the app never disappears from the launcher.
            for (id in listOf(args.id) + args.all.filter { it != args.id }) {
                activity.packageManager.setComponentEnabledSetting(
                    ComponentName(activity.packageName, "$base.Icon_$id"),
                    if (id == args.id) PackageManager.COMPONENT_ENABLED_STATE_ENABLED else PackageManager.COMPONENT_ENABLED_STATE_DISABLED,
                    PackageManager.DONT_KILL_APP,
                )
            }
            invoke.resolve()
        } catch (e: Exception) {
            invoke.reject(e.message)
        }
    }

    /** Hands a verified APK to the system installer, which asks the user to confirm. */
    @Command
    fun installApk(invoke: Invoke) {
        try {
            val args = invoke.parseArgs(InstallArgs::class.java)
            val pkg = activity.packageName
            if (Build.VERSION.SDK_INT >= 26 && !activity.packageManager.canRequestPackageInstalls()) {
                val i = Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:$pkg"))
                activity.startActivity(i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                invoke.resolve(JSObject().put("status", "permission-needed"))
                return
            }
            val uri = FileProvider.getUriForFile(activity, "$pkg.fileprovider", File(args.path))
            val intent = Intent(Intent.ACTION_VIEW)
                .setDataAndType(uri, "application/vnd.android.package-archive")
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
            activity.startActivity(intent)
            invoke.resolve(JSObject().put("status", "started"))
        } catch (e: Exception) {
            invoke.reject(e.message)
        }
    }

    /**
     * Wakes the app periodically with WorkManager for scheduled backups, sync and update checks.
     * Android decides the exact time; the shortest interval it allows is 15 minutes.
     */
    @Command
    fun scheduleBackground(invoke: Invoke) {
        val args = invoke.parseArgs(ScheduleArgs::class.java)
        val constraints = Constraints.Builder()
            .setRequiredNetworkType(if (args.wifiOnly) NetworkType.UNMETERED else NetworkType.CONNECTED)
            .setRequiresCharging(args.chargingOnly)
            .build()
        val request = PeriodicWorkRequestBuilder<BackgroundWorker>(maxOf(15L, args.minutes), TimeUnit.MINUTES)
            .setConstraints(constraints)
            .build()
        WorkManager.getInstance(activity.applicationContext)
            .enqueueUniquePeriodicWork("openpacketlab-background", ExistingPeriodicWorkPolicy.UPDATE, request)
        invoke.resolve()
    }

    fun fireBackground() {
        trigger("background", JSObject())
    }
}

/**
 * Runs due backups, sync and update checks. The work itself lives in the app's web code, so this
 * signals the app if it is still in memory; if Android has closed it, the work runs the next time
 * the app opens (it catches up missed runs).
 */
class BackgroundWorker(context: Context, params: WorkerParameters) : Worker(context, params) {
    override fun doWork(): Result {
        val plugin = NativePlugin.instance ?: return Result.success()
        Handler(Looper.getMainLooper()).post { plugin.fireBackground() }
        Thread.sleep(25_000) // give the app time to finish before Android may suspend it again
        return Result.success()
    }
}
