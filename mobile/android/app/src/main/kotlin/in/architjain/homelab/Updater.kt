package `in`.architjain.homelab

import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.content.FileProvider
import io.flutter.plugin.common.BinaryMessenger
import io.flutter.plugin.common.MethodChannel
import java.io.File

/// The install half of "Check for updates": what this app is, whether this build may install
/// updates at all (only the GitHub build declares the permission), and handing a downloaded
/// APK to Android's installer. Android always shows its own confirmation.
class Updater(messenger: BinaryMessenger, private val context: Context) {
    init {
        MethodChannel(messenger, "homelab/update").setMethodCallHandler { call, result ->
            when (call.method) {
                "info" -> result.success(mapOf("version" to versionName(), "canInstall" to declaresInstall()))
                "install" -> result.success(install(call.argument<String>("path") ?: return@setMethodCallHandler result.error("path", "no file", null)))
                else -> result.notImplemented()
            }
        }
    }

    private fun versionName(): String = context.packageManager.getPackageInfo(context.packageName, 0).versionName ?: "0"

    private fun declaresInstall(): Boolean {
        val pm = context.packageManager
        val info = if (Build.VERSION.SDK_INT >= 33) {
            pm.getPackageInfo(context.packageName, PackageManager.PackageInfoFlags.of(PackageManager.GET_PERMISSIONS.toLong()))
        } else {
            @Suppress("DEPRECATION")
            pm.getPackageInfo(context.packageName, PackageManager.GET_PERMISSIONS)
        }
        return info.requestedPermissions?.contains("android.permission.REQUEST_INSTALL_PACKAGES") == true
    }

    /// "started", or "permission" when the person still has to allow installs from this app
    /// (the settings page for that is opened; they come back and tap Update again).
    private fun install(path: String): String {
        if (!declaresInstall()) return "unsupported"
        if (!context.packageManager.canRequestPackageInstalls()) {
            context.startActivity(
                Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${context.packageName}")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
            )
            return "permission"
        }
        val file = File(path)
        val uri = FileProvider.getUriForFile(context, "${context.packageName}.updates", file)
        context.startActivity(
            Intent(Intent.ACTION_VIEW)
                .setDataAndType(uri, "application/vnd.android.package-archive")
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK),
        )
        return "started"
    }
}
