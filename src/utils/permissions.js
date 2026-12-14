import * as Brightness from 'expo-brightness';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { PermissionsAndroid, Platform } from 'react-native';

const getAndroidStoragePermissions = () => {
  if (Platform.OS !== 'android') return [];
  const apiLevel = Number(Platform.Version) || 0;
  const perms = PermissionsAndroid?.PERMISSIONS || {};
  if (apiLevel >= 33) {
    return [perms.READ_MEDIA_VIDEO, perms.READ_MEDIA_AUDIO].filter(Boolean);
  }
  const list = [perms.READ_EXTERNAL_STORAGE];
  if (apiLevel > 0 && apiLevel <= 28) {
    list.push(perms.WRITE_EXTERNAL_STORAGE);
  }
  return list.filter(Boolean);
};

const PERMISSION_STATUS_KEY_PREFIX = '@adm_permission_';

/**
 * Check current brightness permission status
 * @returns {Promise<{status: string, granted: boolean}>}
 */
export async function checkBrightnessPermission() {
  try {
    const { status } = await Brightness.getPermissionsAsync();
    return {
      status,
      granted: status === 'granted',
    };
  } catch (error) {
    console.error('Error checking brightness permission:', error);
    return {
      status: 'undetermined',
      granted: false,
    };
  }
}

/**
 * Check current storage permission status (platform-specific)
 * @returns {Promise<{status: string, granted: boolean}>}
 */
export async function checkStoragePermission() {
  try {
    if (Platform.OS === 'ios') {
      // iOS has implicit storage access for app's document directory
      return {
        status: 'granted',
        granted: true,
      };
    }

    const perms = getAndroidStoragePermissions();
    if (perms.length === 0 || typeof PermissionsAndroid?.check !== 'function') {
      return {
        status: 'undetermined',
        granted: false,
      };
    }

    const checks = await Promise.all(perms.map((p) => PermissionsAndroid.check(p)));
    const granted = checks.every(Boolean);
    return {
      status: granted ? 'granted' : 'denied',
      granted,
    };
  } catch (error) {
    console.error('Error checking storage permission:', error);
    return {
      status: 'undetermined',
      granted: false,
    };
  }
}

/**
 * Request brightness permission with proper error handling
 * @returns {Promise<{status: string, granted: boolean, error?: string}>}
 */
export async function requestBrightnessPermission() {
  try {
    const { status } = await Brightness.requestPermissionsAsync();
    const granted = status === 'granted';
    
    if (granted) {
      await savePermissionStatus('brightness', 'granted');
    }
    
    return {
      status,
      granted,
      error: granted ? undefined : 'Permission denied by user',
    };
  } catch (error) {
    console.error('Error requesting brightness permission:', error);
    return {
      status: 'denied',
      granted: false,
      error: error.message || 'Failed to request permission',
    };
  }
}

/**
 * Request storage permission with proper error handling (platform-specific)
 * @returns {Promise<{status: string, granted: boolean, error?: string}>}
 */
export async function requestStoragePermission() {
  try {
    if (Platform.OS === 'ios') {
      // iOS has implicit storage access
      await savePermissionStatus('storage', 'granted');
      return {
        status: 'granted',
        granted: true,
      };
    }

    const perms = getAndroidStoragePermissions();
    if (perms.length === 0) {
      return {
        status: 'denied',
        granted: false,
        error: 'Storage permission API unavailable',
      };
    }

    let granted = false;
    let status = 'denied';
    if (typeof PermissionsAndroid?.requestMultiple === 'function') {
      const results = await PermissionsAndroid.requestMultiple(perms);
      const values = perms.map((p) => results?.[p]);
      granted = values.every((r) => r === PermissionsAndroid.RESULTS?.GRANTED || r === 'granted');
      if (granted) {
        status = 'granted';
      } else if (values.some((r) => r === PermissionsAndroid.RESULTS?.NEVER_ASK_AGAIN || r === 'never_ask_again')) {
        status = 'never_ask_again';
      }
    } else if (typeof PermissionsAndroid?.request === 'function') {
      const res = await PermissionsAndroid.request(perms[0]);
      granted = res === PermissionsAndroid.RESULTS?.GRANTED || res === 'granted';
      status = granted ? 'granted' : (res || 'denied');
    }

    if (granted) {
      await savePermissionStatus('storage', 'granted');
      return {
        status: 'granted',
        granted: true,
      };
    }

    return {
      status,
      granted: false,
      error: 'Storage access permission denied by user',
    };
  } catch (error) {
    console.error('Error requesting storage permission:', error);
    return {
      status: 'denied',
      granted: false,
      error: error.message || 'Failed to request permission',
    };
  }
}

/**
 * Save permission status to AsyncStorage
 * @param {string} permissionType - Type of permission (e.g., 'brightness', 'storage')
 * @param {string} status - Permission status (e.g., 'granted', 'denied')
 * @returns {Promise<void>}
 */
export async function savePermissionStatus(permissionType, status) {
  try {
    const key = `${PERMISSION_STATUS_KEY_PREFIX}${permissionType}`;
    await AsyncStorage.setItem(key, status);
  } catch (error) {
    console.error(`Error saving permission status for ${permissionType}:`, error);
  }
}

/**
 * Retrieve permission status from AsyncStorage
 * @param {string} permissionType - Type of permission (e.g., 'brightness', 'storage')
 * @returns {Promise<string|null>}
 */
export async function getPermissionStatus(permissionType) {
  try {
    const key = `${PERMISSION_STATUS_KEY_PREFIX}${permissionType}`;
    return await AsyncStorage.getItem(key);
  } catch (error) {
    console.error(`Error getting permission status for ${permissionType}:`, error);
    return null;
  }
}
