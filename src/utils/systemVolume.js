import { NativeModules, NativeEventEmitter, Platform } from 'react-native';

const { SystemVolumeModule } = NativeModules;
const eventEmitter = SystemVolumeModule ? new NativeEventEmitter(SystemVolumeModule) : null;

/**
 * Get the current system media volume (0.0 to 1.0)
 */
export const getSystemVolume = async () => {
  if (Platform.OS === 'android' && SystemVolumeModule?.getSystemVolume) {
    try {
      const vol = await SystemVolumeModule.getSystemVolume();
      if (typeof vol === 'number' && !isNaN(vol)) {
        return Math.max(0, Math.min(1, vol));
      }
    } catch (_) {}
  }
  return 1;
};

/**
 * Set the system media volume (0.0 to 1.0)
 */
export const setSystemVolume = async (volume, showUI = false) => {
  if (Platform.OS === 'android' && SystemVolumeModule?.setSystemVolume) {
    try {
      const clamped = Math.max(0, Math.min(1, volume));
      const actual = await SystemVolumeModule.setSystemVolume(clamped, showUI);
      if (typeof actual === 'number' && !isNaN(actual)) {
        return actual;
      }
    } catch (_) {}
  }
  return volume;
};

let activeVolumeListenerCount = 0;

/**
 * Listen to hardware volume button presses or system volume changes
 * @param {(volume: number) => void} callback
 * @returns {() => void} unsubscribe function
 */
export const addVolumeListener = (callback) => {
  if (Platform.OS !== 'android' || !SystemVolumeModule || !eventEmitter) {
    return () => {};
  }
  let removed = false;
  let counted = false;
  try {
    if (activeVolumeListenerCount === 0) {
      SystemVolumeModule.startListening();
    }
    activeVolumeListenerCount += 1;
    counted = true;
    const subscription = eventEmitter.addListener('onSystemVolumeChanged', (volume) => {
      if (typeof callback === 'function' && typeof volume === 'number') {
        callback(Math.max(0, Math.min(1, volume)));
      }
    });

    return () => {
      if (removed) return;
      removed = true;
      try {
        subscription.remove();
      } catch (_) {}
      if (counted) {
        activeVolumeListenerCount = Math.max(0, activeVolumeListenerCount - 1);
        if (activeVolumeListenerCount === 0) {
          try {
            SystemVolumeModule.stopListening();
          } catch (_) {}
        }
      }
    };
  } catch (_) {
    if (counted) {
      activeVolumeListenerCount = Math.max(0, activeVolumeListenerCount - 1);
      if (activeVolumeListenerCount === 0) {
        try {
          SystemVolumeModule.stopListening();
        } catch (__) {}
      }
    }
    return () => {};
  }
};
