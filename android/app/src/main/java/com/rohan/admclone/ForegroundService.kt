package com.rohan.admclone

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import androidx.core.app.NotificationCompat

private const val CHANNEL_ID = "adm_foreground_channel"
private const val CHANNEL_NAME = "ADM Foreground Service"
private const val NOTIF_ID = 1523

class ForegroundService : Service() {

  @Volatile
  private var isForegroundStarted = false

  override fun onBind(intent: Intent?): IBinder? = null

  private fun promoteToForeground(): Boolean {
    if (isForegroundStarted) return true
    createChannelIfNeeded()
    val notification = buildNotification(this.applicationContext)
    return try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        val serviceType = ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK
        startForeground(NOTIF_ID, notification, serviceType)
      } else {
        startForeground(NOTIF_ID, notification)
      }
      isForegroundStarted = true
      true
    } catch (_: Throwable) {
      // Fallback without explicit serviceType before giving up, avoiding ForegroundServiceDidNotStartInTimeException
      try {
        startForeground(NOTIF_ID, notification)
        isForegroundStarted = true
        true
      } catch (_: Throwable) {
        false
      }
    }
  }

  override fun onCreate() {
    super.onCreate()
    if (!promoteToForeground()) {
      stopSelf()
    }
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    if (!promoteToForeground()) {
      stopSelf(startId)
      return START_NOT_STICKY
    }
    return START_STICKY
  }

  override fun onDestroy() {
    if (isForegroundStarted) {
      try {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
          stopForeground(STOP_FOREGROUND_REMOVE)
        } else {
          @Suppress("DEPRECATION")
          stopForeground(true)
        }
      } catch (_: Exception) {}
      isForegroundStarted = false
    }
    super.onDestroy()
  }

  private fun createChannelIfNeeded() {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
      val chan = NotificationChannel(CHANNEL_ID, CHANNEL_NAME, NotificationManager.IMPORTANCE_LOW)
      chan.setSound(null, null)
      nm.createNotificationChannel(chan)
    }
  }

  private fun buildNotification(ctx: Context): Notification {
    val builder = NotificationCompat.Builder(ctx, CHANNEL_ID)
      .setContentTitle("ADM: background gateway")
      .setContentText("Keeping torrent gateway active for downloads and external players")
      .setSmallIcon(com.rohan.admclone.R.mipmap.ic_launcher)
      .setPriority(NotificationCompat.PRIORITY_LOW)
      .setOngoing(true)
    return builder.build()
  }
}
