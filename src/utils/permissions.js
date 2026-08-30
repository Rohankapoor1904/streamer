import * as Brightness from 'expo-brightness';
import * as FileSystem from 'expo-file-system/legacy';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';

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

    // Android: Check if we can access the file system
    // Note: Modern Android (API 30+) uses scoped storage, so this checks basic access
    const dirInfo = await FileSystem.getInfoAsync(FileSystem.documentDirectory);
    if (dirInfo.exists) {
      return {
        status: 'granted',
        granted: true,
      };
    }

    return {
      status: 'undetermined',
      granted: false,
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

    // Android: For modern Android (API 30+), scoped storage is used
    // We verify we can access the document directory
    const dirInfo = await FileSystem.getInfoAsync(FileSystem.documentDirectory);
    
    if (dirInfo.exists) {
      await savePermissionStatus('storage', 'granted');
      return {
        status: 'granted',
        granted: true,
      };
    }

    return {
      status: 'denied',
      granted: false,
      error: 'Storage access not available',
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
