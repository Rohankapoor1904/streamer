package com.rohan.admclone

import android.content.Intent
import android.os.Build
import androidx.core.content.ContextCompat
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod

class ForegroundBridgeModule(private val reactContext: ReactApplicationContext) : ReactContextBaseJavaModule(reactContext) {

  override fun getName(): String = "ForegroundBridge"

  @ReactMethod
  fun startService() {
    val intent = Intent(reactContext, ForegroundService::class.java)
    try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        reactContext.startForegroundService(intent)
      } else {
        reactContext.startService(intent)
      }
    } catch (_: Exception) {
      // ignore
    }
  }

  @ReactMethod
  fun stopService() {
    val intent = Intent(reactContext, ForegroundService::class.java)
    try {
      reactContext.stopService(intent)
    } catch (_: Exception) {
      // ignore
    }
  }
}
