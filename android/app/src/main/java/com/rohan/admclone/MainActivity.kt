package com.rohan.admclone

import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.view.View
import android.view.ViewGroup
import android.view.ViewTreeObserver

import com.facebook.react.ReactActivity
import com.facebook.react.ReactActivityDelegate
import com.facebook.react.defaults.DefaultNewArchitectureEntryPoint.fabricEnabled
import com.facebook.react.defaults.DefaultReactActivityDelegate

import expo.modules.ReactActivityDelegateWrapper

class MainActivity : ReactActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    // Set the theme to AppTheme BEFORE onCreate to support
    // coloring the background, status bar, and navigation bar.
    // This is required for expo-splash-screen.
    setTheme(R.style.AppTheme);
    super.onCreate(null)

    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      val content: View? = findViewById(android.R.id.content)
      if (content != null) {
        val startUptimeMs = SystemClock.uptimeMillis()
        var released = false
        val listener = object : ViewTreeObserver.OnPreDrawListener {
          override fun onPreDraw(): Boolean {
            if (released) {
              if (content.viewTreeObserver.isAlive) {
                content.viewTreeObserver.removeOnPreDrawListener(this)
              }
              return true
            }
            val rootGroup = content as? ViewGroup
            val reactRoot = if (rootGroup != null && rootGroup.childCount > 0) {
              rootGroup.getChildAt(0) as? ViewGroup
            } else null
            val ready = (reactRoot != null && reactRoot.childCount > 0) ||
              (SystemClock.uptimeMillis() - startUptimeMs >= 2000L)
            if (ready) {
              released = true
              if (content.viewTreeObserver.isAlive) {
                content.viewTreeObserver.removeOnPreDrawListener(this)
              }
              return true
            }
            return false
          }
        }
        content.viewTreeObserver.addOnPreDrawListener(listener)
        Handler(Looper.getMainLooper()).postDelayed({
          if (!released) {
            released = true
            if (content.viewTreeObserver.isAlive) {
              content.viewTreeObserver.removeOnPreDrawListener(listener)
            }
            content.invalidate()
          }
        }, 2100L)
        try {
          splashScreen.setOnExitAnimationListener { splashView ->
            splashView.animate()
              .alpha(0f)
              .setDuration(110L)
              .withEndAction { splashView.remove() }
              .start()
          }
        } catch (_: Throwable) {}
      }
    }
  }

  /**
   * Returns the name of the main component registered from JavaScript. This is used to schedule
   * rendering of the component.
   */
  override fun getMainComponentName(): String = "main"

  /**
   * Returns the instance of the [ReactActivityDelegate]. We use [DefaultReactActivityDelegate]
   * which allows you to enable New Architecture with a single boolean flags [fabricEnabled]
   */
  override fun createReactActivityDelegate(): ReactActivityDelegate {
    return ReactActivityDelegateWrapper(
          this,
          BuildConfig.IS_NEW_ARCHITECTURE_ENABLED,
          object : DefaultReactActivityDelegate(
              this,
              mainComponentName,
              fabricEnabled
          ){})
  }

  /**
    * Align the back button behavior with Android S
    * where moving root activities to background instead of finishing activities.
    * @see <a href="https://developer.android.com/reference/android/app/Activity#onBackPressed()">onBackPressed</a>
    */
  override fun invokeDefaultOnBackPressed() {
      if (Build.VERSION.SDK_INT <= Build.VERSION_CODES.R) {
          if (!moveTaskToBack(false)) {
              // For non-root activities, use the default implementation to finish them.
              super.invokeDefaultOnBackPressed()
          }
          return
      }

      // Use the default back button implementation on Android S
      // because it's doing more than [Activity.moveTaskToBack] in fact.
      super.invokeDefaultOnBackPressed()
  }
}
