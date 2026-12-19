package com.rohan.admclone

import android.app.Application
import android.content.res.Configuration

import com.facebook.react.PackageList
import com.facebook.react.ReactApplication
import com.facebook.react.ReactNativeApplicationEntryPoint.loadReactNative
import com.facebook.react.ReactNativeHost
import com.facebook.react.ReactPackage
import com.facebook.react.ReactHost
import com.facebook.react.common.ReleaseLevel
import com.facebook.react.defaults.DefaultReactHost.getDefaultReactHost
import com.facebook.react.defaults.DefaultNewArchitectureEntryPoint
import com.facebook.react.defaults.DefaultReactNativeHost

import android.util.Log
import com.facebook.soloader.SoLoader
import expo.modules.ApplicationLifecycleDispatcher

class MainApplication : Application(), ReactApplication {

    /**
     * Captures every native (Java/Kotlin) uncaught exception — e.g. OutOfMemoryError —
     * into files/native_crash_log.txt as JSON lines BEFORE the process dies, then
     * chains to the previous handler so normal crash behaviour is preserved.
     * The JS logger merges this file into Settings → View Error Logs.
     */
    private fun installNativeCrashLogger() {
        try {
            val previousHandler = Thread.getDefaultUncaughtExceptionHandler()
            Thread.setDefaultUncaughtExceptionHandler { thread, throwable ->
                try {
                    val crashFile = java.io.File(filesDir, "native_crash_log.txt")
                    // Rotation: keep the file from growing unbounded across crashes.
                    try {
                        if (crashFile.length() > 256 * 1024) {
                            val kept = crashFile.readLines().takeLast(40)
                            crashFile.writeText(kept.joinToString("\n") + "\n")
                        }
                    } catch (_: Throwable) {
                    }
                    val timestamp = java.text.SimpleDateFormat(
                        "yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", java.util.Locale.US
                    ).apply {
                        timeZone = java.util.TimeZone.getTimeZone("UTC")
                    }.format(java.util.Date())
                    val stackBuilder = StringBuilder(throwable?.stackTraceToString() ?: "")
                    var cause = throwable?.cause
                    var depth = 0
                    while (cause != null && depth < 6) {
                        stackBuilder.append("\nCaused by: ").append(cause.javaClass.name)
                            .append(": ").append(cause.message).append("\n")
                            .append(cause.stackTraceToString())
                        cause = cause.cause
                        depth += 1
                    }
                    val entry = org.json.JSONObject()
                    entry.put("timestamp", timestamp)
                    entry.put("thread", thread?.name ?: "unknown")
                    entry.put("exception", throwable?.javaClass?.name ?: "Unknown")
                    entry.put("message", throwable?.message ?: "")
                    entry.put("stack", stackBuilder.toString().take(12000))
                    entry.put("version", BuildConfig.VERSION_NAME)
                    entry.put("versionCode", BuildConfig.VERSION_CODE)
                    crashFile.appendText(entry.toString() + "\n")
                } catch (_: Throwable) {
                    // Never let the crash logger itself break crash handling.
                }
                previousHandler?.uncaughtException(thread, throwable)
            }
        } catch (_: Throwable) {
        }
    }

    override val reactNativeHost: ReactNativeHost by lazy {
      object : DefaultReactNativeHost(this) {
        override fun getPackages(): List<ReactPackage> =
            PackageList(this).packages.apply {
              // Packages that cannot be autolinked yet can be added manually here, for example:
              // add(MyReactNativePackage())
              try {
                add(ForegroundBridgePackage())
                add(ProviderHttpPackage())
                add(LocalStreamProxyPackage())
              } catch (e: Throwable) {
                // ignore if package cannot be added
              }
            }

          override fun getJSMainModuleName(): String = ".expo/.virtual-metro-entry"

          override fun getUseDeveloperSupport(): Boolean = BuildConfig.DEBUG

          // New Architecture enabled — nodejs-mobile-react-native runs via the
          // bridge interop layer (ReactNativeModuleRegistry) in RN 0.74+.
          override val isNewArchEnabled: Boolean = BuildConfig.IS_NEW_ARCHITECTURE_ENABLED
        }
    }

  // New Architecture: provide the ReactHost so ReactActivityDelegateWrapper
  // uses the New Arch path (ReactDelegate) correctly.
  override val reactHost: ReactHost
    get() = getDefaultReactHost(applicationContext, reactNativeHost)

  override fun onCreate() {
    super.onCreate()
    // Must be first: capture crashes that happen during early startup too.
    installNativeCrashLogger()
    try {
      NetworkResilienceHelper.installReactNativeHttpFactory(this)
    } catch (t: Throwable) {
      Log.w("MainApplication", "Failed to install RN OkHttp factory: ${t.message}")
    }
    DefaultNewArchitectureEntryPoint.releaseLevel = try {
      ReleaseLevel.valueOf(BuildConfig.REACT_NATIVE_RELEASE_LEVEL.uppercase())
    } catch (e: IllegalArgumentException) {
      ReleaseLevel.STABLE
    }
    // loadReactNative initializes SoLoader and loads the New Architecture
    // native entry point. Required before any React Native host is accessed.
    try {
      loadReactNative(this)
    } catch (t: Throwable) {
      Log.w("MainApplication", "loadReactNative failed, falling back: ${t.message}")
      // Fallback: ensure SoLoader is at least initialized
      SoLoader.init(this, false)
    }
    // onApplicationCreate initialises all Expo modules via Kotlin reflection.
    // If kotlin-reflect has an ABI mismatch (e.g. 2.1.x vs a 2.0.x-compiled AAR)
    // it throws KotlinReflectionInternalError – an Error, not an Exception –
    // which would otherwise kill the process before React Native even starts.
    // Catching Throwable lets RN boot and show a JS-level error instead of a
    // native "App keeps stopping" dialog, making the real cause visible.
    try {
      ApplicationLifecycleDispatcher.onApplicationCreate(this)
    } catch (t: Throwable) {
      Log.e("MainApplication", "Expo modules init failed (kotlin-reflect ABI mismatch?): ${t.message}", t)
    }
    try {
      NetworkResilienceHelper.installGlideHttpClient(this)
    } catch (t: Throwable) {
      Log.w("MainApplication", "Failed to install Glide OkHttp client: ${t.message}")
    }
  }

  override fun onConfigurationChanged(newConfig: Configuration) {
    super.onConfigurationChanged(newConfig)
    ApplicationLifecycleDispatcher.onConfigurationChanged(this, newConfig)
  }

  override fun onTrimMemory(level: Int) {
    super.onTrimMemory(level)
    try {
      com.bumptech.glide.Glide.get(this).trimMemory(level)
      if (level >= android.content.ComponentCallbacks2.TRIM_MEMORY_RUNNING_LOW) {
        com.bumptech.glide.Glide.get(this).clearMemory()
      }
    } catch (_: Throwable) {
    }
  }

  override fun onLowMemory() {
    super.onLowMemory()
    try {
      com.bumptech.glide.Glide.get(this).clearMemory()
    } catch (_: Throwable) {
    }
  }
}

