package com.rohan.admclone

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.media.AudioManager
import android.os.Build
import com.facebook.react.bridge.*
import com.facebook.react.modules.core.DeviceEventManagerModule
import kotlin.math.roundToInt

class SystemVolumeModule(private val reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    private val audioManager: AudioManager by lazy {
        reactContext.getSystemService(Context.AUDIO_SERVICE) as AudioManager
    }
    @Volatile
    private var volumeReceiver: BroadcastReceiver? = null
    private val receiverLock = Any()

    override fun getName(): String = "SystemVolumeModule"

    @ReactMethod
    fun getSystemVolume(promise: Promise) {
        try {
            val current = audioManager.getStreamVolume(AudioManager.STREAM_MUSIC)
            val max = audioManager.getStreamMaxVolume(AudioManager.STREAM_MUSIC)
            val volume = if (max > 0) current.toFloat() / max.toFloat() else 0f
            promise.resolve(volume.toDouble())
        } catch (e: Exception) {
            promise.reject("ERR_VOLUME", e.message, e)
        }
    }

    @ReactMethod
    fun setSystemVolume(volume: Float, showUI: Boolean, promise: Promise) {
        try {
            val max = audioManager.getStreamMaxVolume(AudioManager.STREAM_MUSIC)
            val clamped = volume.coerceIn(0f, 1f)
            val targetIndex = (clamped * max).roundToInt()
            val flags = if (showUI) AudioManager.FLAG_SHOW_UI else 0
            audioManager.setStreamVolume(AudioManager.STREAM_MUSIC, targetIndex, flags)
            val actual = if (max > 0) audioManager.getStreamVolume(AudioManager.STREAM_MUSIC).toFloat() / max.toFloat() else 0f
            promise.resolve(actual.toDouble())
        } catch (e: Exception) {
            promise.reject("ERR_SET_VOLUME", e.message, e)
        }
    }

    @ReactMethod
    fun startListening() {
        synchronized(receiverLock) {
            if (volumeReceiver != null) return
            val receiver = object : BroadcastReceiver() {
                override fun onReceive(context: Context?, intent: Intent?) {
                    if (intent?.action == "android.media.VOLUME_CHANGED_ACTION") {
                        val streamType = intent.getIntExtra("android.media.EXTRA_VOLUME_STREAM_TYPE", -1)
                        if (streamType == AudioManager.STREAM_MUSIC) {
                            val max = audioManager.getStreamMaxVolume(AudioManager.STREAM_MUSIC)
                            val current = audioManager.getStreamVolume(AudioManager.STREAM_MUSIC)
                            val volume = if (max > 0) current.toFloat() / max.toFloat() else 0f
                            sendEvent("onSystemVolumeChanged", volume.toDouble())
                        }
                    }
                }
            }
            val filter = IntentFilter("android.media.VOLUME_CHANGED_ACTION")
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                    reactContext.registerReceiver(receiver, filter, Context.RECEIVER_EXPORTED)
                } else {
                    reactContext.registerReceiver(receiver, filter)
                }
                volumeReceiver = receiver
            } catch (_: Exception) {
                volumeReceiver = null
            }
        }
    }

    @ReactMethod
    fun stopListening() {
        synchronized(receiverLock) {
            volumeReceiver?.let {
                try {
                    reactContext.unregisterReceiver(it)
                } catch (_: Exception) {}
                volumeReceiver = null
            }
        }
    }

    @ReactMethod
    fun addListener(eventName: String) {
        // Required for RN NativeEventEmitter
    }

    @ReactMethod
    fun removeListeners(count: Int) {
        // Required for RN NativeEventEmitter
    }

    private fun sendEvent(eventName: String, params: Any?) {
        if (reactContext.hasActiveReactInstance()) {
            reactContext
                .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
                .emit(eventName, params)
        }
    }

    override fun invalidate() {
        stopListening()
        super.invalidate()
    }
}
