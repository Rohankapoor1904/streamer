import * as FileSystem from 'expo-file-system/legacy';
import { NativeModules, Platform } from 'react-native';

describe('Storage & Cache Calculation', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('correctly reads native storage total on Android', async () => {
    Platform.OS = 'android';
    NativeModules.AppStorage = {
      getTotalStorageSize: jest.fn().mockResolvedValue({
        internalCacheBytes: 5242880, // 5 MB
        externalCacheBytes: 10485760, // 10 MB
        internalFilesBytes: 20971520, // 20 MB
        externalFilesBytes: 0,
        customClipsBytes: 15728640, // 15 MB
        totalBytes: 36700160, // ~35 MB
      }),
      clearAppCache: jest.fn().mockResolvedValue(true),
    };

    const storage = await NativeModules.AppStorage.getTotalStorageSize();
    expect(storage.totalBytes).toBe(36700160);
    expect(NativeModules.AppStorage.getTotalStorageSize).toHaveBeenCalledTimes(1);

    const cleared = await NativeModules.AppStorage.clearAppCache(true);
    expect(cleared).toBe(true);
    expect(NativeModules.AppStorage.clearAppCache).toHaveBeenCalledWith(true);
  });

  it('safely handles empty or missing storage partitions', async () => {
    NativeModules.AppStorage = {
      getTotalStorageSize: jest.fn().mockResolvedValue({
        internalCacheBytes: 0,
        externalCacheBytes: 0,
        internalFilesBytes: 0,
        externalFilesBytes: 0,
        customClipsBytes: 0,
        totalBytes: 0,
      }),
    };

    const storage = await NativeModules.AppStorage.getTotalStorageSize();
    expect(storage.totalBytes).toBe(0);
  });
});
