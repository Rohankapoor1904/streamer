package com.rohan.admclone

import android.app.PictureInPictureParams
import android.os.Build
import android.util.Rational
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod

class PictureInPictureModule(private val context: ReactApplicationContext) :
  ReactContextBaseJavaModule(context) {

  override fun getName(): String = "PictureInPictureModule"

  @ReactMethod
  fun enter(width: Double, height: Double, promise: Promise) {
    val activity = context.currentActivity
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O || activity == null) {
      promise.resolve(false)
      return
    }

    try {
      val safeWidth = width.coerceAtLeast(1.0)
      val safeHeight = height.coerceAtLeast(1.0)
      val params = PictureInPictureParams.Builder()
        .setAspectRatio(Rational(safeWidth.toInt(), safeHeight.toInt()))
        .build()
      promise.resolve(activity.enterPictureInPictureMode(params))
    } catch (error: Throwable) {
      promise.reject("PIP_FAILED", error.message, error)
    }
  }
}
