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

    override val reactNativeHost: ReactNativeHost by lazy {
      object : DefaultReactNativeHost(this) {
        override fun getPackages(): List<ReactPackage> =
            PackageList(this).packages.apply {
              // Packages that cannot be autolinked yet can be added manually here, for example:
              // add(MyReactNativePackage())
              try {
                add(ForegroundBridgePackage())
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
  }

  override fun onConfigurationChanged(newConfig: Configuration) {
    super.onConfigurationChanged(newConfig)
    ApplicationLifecycleDispatcher.onConfigurationChanged(this, newConfig)
  }
}

