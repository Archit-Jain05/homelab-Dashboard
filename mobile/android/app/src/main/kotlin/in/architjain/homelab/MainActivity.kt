package `in`.architjain.homelab

import android.content.Context
import android.os.Build
import io.flutter.embedding.android.FlutterFragmentActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel

// A FragmentActivity, because Android's fingerprint sheet needs one (local_auth).
class MainActivity : FlutterFragmentActivity() {
    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode == Push.ASK) Push.answered()
    }

    // The app hands the home-screen widget its server and read-only key ("configure"), and asks it to read again ("update").
    override fun configureFlutterEngine(engine: FlutterEngine) {
        super.configureFlutterEngine(engine)
        Updater(engine.dartExecutor.binaryMessenger, this)   // "Check for updates" (update.dart)
        MethodChannel(engine.dartExecutor.binaryMessenger, "homelab/key").setMethodCallHandler { call, result -> DeviceKey.onMethod(this, call, result) }
        MethodChannel(engine.dartExecutor.binaryMessenger, "homelab/push").setMethodCallHandler { call, result -> Push.onMethod(this, call, result) }
        MethodChannel(engine.dartExecutor.binaryMessenger, "homelab/widget").setMethodCallHandler { call, result ->
            when (call.method) {
                "configure" -> {
                    getSharedPreferences(HomelabWidget.PREFS, Context.MODE_PRIVATE).edit()
                        .putString("server", call.argument<String>("server"))
                        .putString("key", call.argument<String>("key"))
                        .putString("accessId", call.argument<String>("accessId") ?: "")
                        .putString("accessSecret", call.argument<String>("accessSecret") ?: "")
                        .apply()
                    HomelabWidget.updateAll(this)
                    result.success(null)
                }
                "clear" -> { getSharedPreferences(HomelabWidget.PREFS, Context.MODE_PRIVATE).edit().clear().apply(); HomelabWidget.updateAll(this); result.success(null) }
                "update" -> { HomelabWidget.updateAll(this); result.success(null) }
                "hideInRecents" -> {  // the fingerprint lock: no picture of the dashboard in the app switcher
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) setRecentsScreenshotEnabled(call.arguments != true)
                    result.success(null)
                }
                else -> result.notImplemented()
            }
        }
    }
}
