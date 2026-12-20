package `in`.architjain.homelab

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.view.View
import android.widget.RemoteViews
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import kotlin.concurrent.thread

/**
 * The home-screen widget. It reads the dashboard's read-only summary (/api/widget) with the widget key the app saved
 * (MainActivity, "configure"), every 30 minutes and whenever the app asks ("update"). Tapping it opens the app.
 */
class HomelabWidget : AppWidgetProvider() {
    override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
        val pending = goAsync()
        thread {
            try {
                // the last reading first: after an app update or a restart Android shows the empty layout until told otherwise
                val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
                val last = prefs.getString("last", null)?.let { runCatching { JSONObject(it) }.getOrNull() }
                val lastAt = prefs.getString("lastAt", "") ?: ""
                if (last != null) render(context, Result.Ok(last), lastAt).let { v -> ids.forEach { manager.updateAppWidget(it, v) } }
                var result = fetch(context)
                if (result == Result.Down) { // one missed read happens (the phone just woke up): try again before saying so
                    Thread.sleep(2000)
                    result = fetch(context)
                }
                val now = SimpleDateFormat("HH:mm", Locale.getDefault()).format(Date())
                if (result is Result.Ok) prefs.edit().putString("last", result.json.toString()).putString("lastAt", now).apply()
                val views = if (result == Result.Down && last != null) {
                    // keep the numbers, and say they are old
                    render(context, Result.Ok(last), lastAt).apply {
                        setTextColor(R.id.dot, MUTED)
                        setTextViewText(R.id.updated, "No answer at $now  ·  showing $lastAt")
                    }
                } else render(context, result, now)
                ids.forEach { manager.updateAppWidget(it, views) }
            } finally {
                pending.finish()
            }
        }
    }

    companion object {
        const val PREFS = "homelab_widget"
        private const val GREEN = 0xFF4ADE80.toInt()
        private const val AMBER = 0xFFF9A53F.toInt()
        private const val RED = 0xFFFB8A8A.toInt()
        private const val MUTED = 0xFF9A9AA6.toInt()
        private val APP_ROWS = intArrayOf(R.id.app1, R.id.app2, R.id.app3, R.id.app4, R.id.app5)
        private val APP_DOTS = intArrayOf(R.id.app1_dot, R.id.app2_dot, R.id.app3_dot, R.id.app4_dot, R.id.app5_dot)
        private val APP_NAMES = intArrayOf(R.id.app1_name, R.id.app2_name, R.id.app3_name, R.id.app4_name, R.id.app5_name)
        private val APP_STATES = intArrayOf(R.id.app1_state, R.id.app2_state, R.id.app3_state, R.id.app4_state, R.id.app5_state)

        /** Asks every Homelab widget on the home screen to read the server again. */
        fun updateAll(context: Context) {
            val manager = AppWidgetManager.getInstance(context)
            val ids = manager.getAppWidgetIds(ComponentName(context, HomelabWidget::class.java))
            if (ids.isEmpty()) return
            context.sendBroadcast(Intent(context, HomelabWidget::class.java).apply {
                action = AppWidgetManager.ACTION_APPWIDGET_UPDATE
                putExtra(AppWidgetManager.EXTRA_APPWIDGET_IDS, ids)
            })
        }

        private sealed class Result {
            class Ok(val json: JSONObject) : Result()
            object NotSetUp : Result()
            object Down : Result()
            object BadKey : Result()
            object Blocked : Result() // a web page instead of the summary: Cloudflare Access turned the widget away
        }

        private fun fetch(context: Context): Result {
            val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            val server = prefs.getString("server", null)
            val key = prefs.getString("key", null)
            if (server.isNullOrEmpty() || key.isNullOrEmpty()) return Result.NotSetUp
            return try {
                val c = URL("$server/api/widget").openConnection() as HttpURLConnection
                c.connectTimeout = 8000
                c.readTimeout = 20000 // two tries must fit in the minute Android gives a widget
                c.setRequestProperty("Authorization", "Bearer $key")
                val accessId = prefs.getString("accessId", "") ?: ""
                val accessSecret = prefs.getString("accessSecret", "") ?: ""
                if (accessId.isNotEmpty() && accessSecret.isNotEmpty()) {   // a public address behind Cloudflare Access
                    c.setRequestProperty("CF-Access-Client-Id", accessId)
                    c.setRequestProperty("CF-Access-Client-Secret", accessSecret)
                }
                try {
                    if (c.responseCode == 403) return Result.Blocked
                    if (c.responseCode != 200) return Result.BadKey
                    val body = c.inputStream.bufferedReader().use { it.readText() }
                    if (!body.trimStart().startsWith("{")) return Result.Blocked
                    Result.Ok(JSONObject(body))
                } finally {
                    c.disconnect()
                }
            } catch (e: Exception) {
                Result.Down // no connection: the Pi, Tailscale or the dashboard is down
            }
        }

        private fun render(context: Context, result: Result, time: String): RemoteViews {
            val v = RemoteViews(context.packageName, R.layout.homelab_widget)
            val open = context.packageManager.getLaunchIntentForPackage(context.packageName)
            if (open != null) v.setOnClickPendingIntent(R.id.root, PendingIntent.getActivity(context, 0, open, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT))
            when (result) {
                is Result.Ok -> fill(v, result.json, time)
                else -> {
                    val (dot, title, note) = when (result) {
                        Result.Down -> Triple(RED, "Server down", "No answer from the Pi. Tap to open the app.")
                        Result.BadKey -> Triple(AMBER, "Widget key not accepted", "Open the app to make a new one.")
                        Result.Blocked -> Triple(AMBER, "Blocked by Cloudflare Access", "Check the service token in the app's sign-in screen.")
                        else -> Triple(MUTED, "Not set up yet", "Open the app and sign in.")
                    }
                    v.setTextColor(R.id.dot, dot)
                    v.setTextViewText(R.id.uptime, "")
                    v.setTextViewText(R.id.status, title)
                    v.setTextViewText(R.id.alert, note)
                    v.setTextViewText(R.id.updated, "Tried at $time")
                    APP_ROWS.forEach { v.setViewVisibility(it, View.GONE) }
                }
            }
            return v
        }

        private fun fill(v: RemoteViews, j: JSONObject, time: String) {
            val attention = j.optInt("attention")
            v.setTextColor(R.id.dot, if (j.optBoolean("ok") && attention == 0) GREEN else AMBER)
            val up = j.optString("uptime")
            v.setTextViewText(R.id.uptime, if (up.isEmpty()) "" else "Up $up")
            v.setTextViewText(R.id.status, j.optString("status"))
            val mem = j.optInt("usedPct"); val temp = j.optInt("tempC"); val disk = j.optInt("diskUsedPct")
            v.setTextViewText(R.id.mem, "$mem%"); v.setProgressBar(R.id.mem_bar, 100, mem, false)
            v.setTextViewText(R.id.temp, "$temp°"); v.setProgressBar(R.id.temp_bar, 100, minOf(100, temp * 100 / 85), false)
            v.setTextViewText(R.id.disk, "$disk%"); v.setProgressBar(R.id.disk_bar, 100, disk, false)
            // "Immich=unhealthy;n8n=running"
            val apps = j.optString("apps").split(';').filter { it.contains('=') }.map { it.substringBeforeLast('=') to it.substringAfterLast('=') }
            APP_ROWS.forEachIndexed { i, row ->
                val app = apps.getOrNull(i)
                if (app == null) { v.setViewVisibility(row, View.GONE); return@forEachIndexed }
                val (name, state) = app
                val colour = when (state) { "running" -> GREEN; "unhealthy" -> AMBER; else -> RED }
                v.setViewVisibility(row, View.VISIBLE)
                v.setTextColor(APP_DOTS[i], colour)
                v.setTextViewText(APP_NAMES[i], name)
                val more = i == APP_ROWS.size - 1 && apps.size > APP_ROWS.size
                v.setTextViewText(APP_STATES[i], if (more) "+${apps.size - i} more" else state.replaceFirstChar { it.uppercase() })
                v.setTextColor(APP_STATES[i], if (state == "running" || more) MUTED else colour)
            }
            // "!Disk trend=2 h ago;Pi booted=1 day ago": the newest alert, "!" first when it needs attention
            val first = j.optString("alerts").split(';').firstOrNull { it.contains('=') }
            if (first == null) {
                v.setTextViewText(R.id.alert, "No alerts in the last 14 days"); v.setTextColor(R.id.alert, MUTED)
            } else {
                val warn = first.startsWith("!")
                v.setTextViewText(R.id.alert, (if (warn) "! " else "") + first.removePrefix("!").substringBeforeLast('=') + "  ·  " + first.substringAfterLast('='))
                v.setTextColor(R.id.alert, if (warn) AMBER else MUTED)
            }
            val sessions = j.optInt("sessions")
            v.setTextViewText(R.id.updated, "$sessions Claude ${if (sessions == 1) "session" else "sessions"}  ·  backup ${j.optString("backupAgo")}  ·  read at $time")
        }
    }
}
