package `in`.architjain.homelab

import android.Manifest
import android.app.Activity
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.util.Base64
import com.google.firebase.FirebaseApp
import com.google.firebase.messaging.FirebaseMessaging
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import io.flutter.plugin.common.MethodCall
import io.flutter.plugin.common.MethodChannel
import org.json.JSONObject
import javax.crypto.Cipher
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec

/**
 * Server notifications (pi/notifyd.py). They arrive through Google's push service with their text sealed; the key that opens
 * it came from the Pi when this phone signed in and never leaves the phone. Plain Android, so it works with the app closed.
 */
object Push {
    private const val PREFS = "homelab_push"
    private const val URGENT = "problems"
    private const val QUIET = "updates"
    const val ASK = 71 // the permission request's number, answered in MainActivity

    private fun prefs(c: Context) = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    private fun manager(c: Context) = c.getSystemService(NotificationManager::class.java)

    /** False in a build made without google-services.json. */
    private fun possible(c: Context) = FirebaseApp.getApps(c).isNotEmpty()
    private fun permitted(c: Context) = manager(c).areNotificationsEnabled()

    private var asking: (() -> Unit)? = null

    fun onMethod(activity: Activity, call: MethodCall, result: MethodChannel.Result) {
        val p = prefs(activity)
        when (call.method) {
            // decided: the person has turned it on or off here before; on: it is on and Android lets it through
            "state" -> result.success(mapOf("possible" to possible(activity), "decided" to p.contains("on"), "on" to (p.getBoolean("on", false) && permitted(activity))))
            "enable" -> {
                if (!possible(activity)) return result.error("none", "This build of the app has no push service", null)
                val topic = call.argument<String>("topic") ?: ""
                val key = call.argument<String>("key") ?: ""
                if (!Regex("h[0-9a-f]{40}").matches(topic) || key.isEmpty()) return result.error("setup", "The server has no push set up yet", null)
                val go = {
                    val old = p.getString("topic", null)
                    if (old != null && old != topic) FirebaseMessaging.getInstance().unsubscribeFromTopic(old)
                    val allowed = permitted(activity)
                    p.edit().putBoolean("on", allowed).putString("topic", topic).putString("key", key).apply()
                    if (!allowed) result.success(false)
                    else {
                        channels(activity)
                        FirebaseMessaging.getInstance().isAutoInitEnabled = true // keeps the phone's address fresh from now on
                        FirebaseMessaging.getInstance().subscribeToTopic(topic).addOnCompleteListener {
                            if (it.isSuccessful) result.success(true)
                            else {
                                p.edit().remove("on").apply() // not decided: the app tries again at its next start
                                result.error("google", "Google's push service did not answer. Check the phone's internet connection.", null)
                            }
                        }
                    }
                    Unit
                }
                if (Build.VERSION.SDK_INT >= 33 && activity.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                    asking = go
                    activity.requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), ASK)
                } else go()
            }
            // signing out forgets everything; turning the switch off only remembers that it is off
            "disable" -> {
                p.getString("topic", null)?.let {
                    if (possible(activity)) {
                        FirebaseMessaging.getInstance().unsubscribeFromTopic(it)
                        FirebaseMessaging.getInstance().isAutoInitEnabled = false
                    }
                }
                p.edit().clear().apply()
                if (call.arguments == true) p.edit().putBoolean("on", false).apply()
                result.success(null)
            }
            else -> result.notImplemented()
        }
    }

    fun answered() {
        asking?.invoke()
        asking = null
    }

    /** Google gave the phone a new address: join the channel again. */
    fun rejoin(c: Context) {
        val p = prefs(c)
        if (p.getBoolean("on", false)) p.getString("topic", null)?.let { FirebaseMessaging.getInstance().subscribeToTopic(it) }
    }

    private fun channels(c: Context) {
        if (Build.VERSION.SDK_INT < 26) return // Android 7: no channels, the priority below decides
        manager(c).createNotificationChannel(NotificationChannel(URGENT, "Problems", NotificationManager.IMPORTANCE_HIGH).apply { description = "The server is offline, an app is down, disk or power trouble" })
        manager(c).createNotificationChannel(NotificationChannel(QUIET, "Good news and routine", NotificationManager.IMPORTANCE_LOW).apply { description = "Back online, backups done, sign-ins. No sound." })
    }

    private fun open(key: String, blob: String): JSONObject {
        val raw = Base64.decode(blob, Base64.DEFAULT)
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE, SecretKeySpec(Base64.decode(key, Base64.DEFAULT), "AES"), GCMParameterSpec(128, raw, 0, 12))
        return JSONObject(String(cipher.doFinal(raw, 12, raw.size - 12), Charsets.UTF_8))
    }

    /** The watcher's own two messages: it has no key, and they say nothing private. */
    private fun fromWatcher(kind: String, at: Long) = when (kind) {
        "offline" -> JSONObject(mapOf("title" to "Server is offline", "text" to "Nothing heard from it for over 3 minutes. The power or the internet may be out.", "level" to "bad", "tag" to "server", "at" to at))
        "hung" -> JSONObject(mapOf("title" to "Server is not responding", "text" to "It's still connected, but nothing on it answers. It may be stuck.", "level" to "bad", "tag" to "server", "at" to at))
        else -> null
    }

    fun show(c: Context, data: Map<String, String>) {
        val p = prefs(c)
        if (!p.getBoolean("on", false)) return
        val e = try {
            data["blob"]?.let { open(p.getString("key", "")!!, it) } ?: fromWatcher(data["kind"] ?: "", data["at"]?.toLongOrNull() ?: 0)
        } catch (_: Exception) {
            null // not sealed with this Pi's key
        } ?: return
        channels(c)
        val urgent = e.optString("level") == "bad" || e.optString("level") == "warn"
        val text = e.optString("text")
        val tap = PendingIntent.getActivity(c, 0, Intent(c, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        @Suppress("DEPRECATION")
        val builder = if (Build.VERSION.SDK_INT >= 26) Notification.Builder(c, if (urgent) URGENT else QUIET)
            else Notification.Builder(c).setPriority(if (urgent) Notification.PRIORITY_HIGH else Notification.PRIORITY_LOW).setDefaults(if (urgent) Notification.DEFAULT_ALL else 0)
        val n = builder
            .setSmallIcon(R.drawable.ic_notify)
            .setColor(if (urgent) 0xFFFB8A8A.toInt() else 0xFF33DBF5.toInt())
            .setContentTitle(e.optString("title"))
            .setContentText(text)
            .setStyle(Notification.BigTextStyle().bigText(text))
            .setWhen(e.optLong("at") * 1000)
            .setShowWhen(true)
            .setContentIntent(tap)
            .setAutoCancel(true)
            .build()
        // the same tag replaces: "n8n is down" becomes "n8n is running again" instead of a second line
        manager(c).notify(e.optString("tag", "homelab"), 1, n)
    }
}

class HomelabMessages : FirebaseMessagingService() {
    override fun onMessageReceived(message: RemoteMessage) = Push.show(this, message.data)
    override fun onNewToken(token: String) = Push.rejoin(this)
}
