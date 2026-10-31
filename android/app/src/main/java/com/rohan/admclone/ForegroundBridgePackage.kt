package com.rohan.admclone

import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.uimanager.ViewManager

class ForegroundBridgePackage : ReactPackage {
  override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> {
    return listOf(
      ForegroundBridgeModule(reactContext),
      VideoTrimmerModule(reactContext),
      AppStorageModule(reactContext),
      FFmpegTrimmerModule(reactContext),
      SystemVolumeModule(reactContext),
      PictureInPictureModule(reactContext)
    )
  }

  override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<*, *>> = emptyList()
}
