package com.rohan.admclone

import android.app.PictureInPictureParams
import android.content.pm.PackageManager
import android.os.Build
import android.util.Rational
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.math.roundToInt

class PictureInPictureModule(private val context: ReactApplicationContext) :
  ReactContextBaseJavaModule(context) {

  override fun getName(): String = "PictureInPictureModule"

  @ReactMethod
  fun enter(width: Double, height: Double, promise: Promise) {
    val activity = context.currentActivity
    if (
      Build.VERSION.SDK_INT < Build.VERSION_CODES.O ||
      activity == null ||
      activity.isFinishing ||
      activity.isDestroyed ||
      !activity.packageManager.hasSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE)
    ) {
      promise.resolve(false)
      return
    }

    val safeWidth = if (width.isFinite() && width > 0.0) width else 16.0
    val safeHeight = if (height.isFinite() && height > 0.0) height else 9.0
    // Android enforces aspect ratios within [1 / 2.39, 2.39]
    val ratio = (safeWidth / safeHeight).coerceIn(0.42, 2.38)
    val aspectRational = Rational((ratio * 1000.0).roundToInt(), 1000)

    val settled = AtomicBoolean(false)
    activity.runOnUiThread {
      if (!settled.compareAndSet(false, true)) return@runOnUiThread
      if (activity.isFinishing || activity.isDestroyed) {
        promise.resolve(false)
        return@runOnUiThread
      }
      try {
        val params = PictureInPictureParams.Builder()
          .setAspectRatio(aspectRational)
          .build()
        promise.resolve(activity.enterPictureInPictureMode(params))
      } catch (error: Throwable) {
        promise.reject("PIP_FAILED", error.message, error)
      }
    }
  }
}
