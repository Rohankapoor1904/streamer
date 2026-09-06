/**
 * Tests for the Vega-ported provider auto-update service.
 */
jest.mock('../../src/utils/providerUpdateNotifications', () => ({
  showUpdateProgress: jest.fn(() => Promise.resolve()),
  showUpdateComplete: jest.fn(() => Promise.resolve()),
  cancelUpdateProgress: jest.fn(() => Promise.resolve()),
}));

import { extensionManager } from '../../src/utils/ExtensionManager';
import { updateProvidersService } from '../../src/utils/UpdateProviders';
import {
  showUpdateProgress,
  showUpdateComplete,
} from '../../src/utils/providerUpdateNotifications';

describe('UpdateProviders service (vega reference port)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    updateProvidersService.isUpdating = false;
    extensionManager.installedProviders = [];
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('isNewerVersion', () => {
    test('detects a higher minor/patch segment', () => {
      expect(updateProvidersService.isNewerVersion('1.4', '1.0.0')).toBe(true);
      expect(updateProvidersService.isNewerVersion('2.20', '2.19')).toBe(true);
      expect(updateProvidersService.isNewerVersion('1.0.1', '1.0')).toBe(true);
    });

    test('rejects equal or older versions', () => {
      expect(updateProvidersService.isNewerVersion('1.0.0', '1.0.0')).toBe(false);
      expect(updateProvidersService.isNewerVersion('1.3', '1.4')).toBe(false);
      expect(updateProvidersService.isNewerVersion('0.9', '1.0')).toBe(false);
    });

    test('handles missing versions defensively', () => {
      expect(updateProvidersService.isNewerVersion(null, '1.0.0')).toBe(false);
      expect(updateProvidersService.isNewerVersion('1.4', undefined)).toBe(true);
    });
  });

  describe('checkForUpdates', () => {
    test('flags installed providers whose repo version is newer', async () => {
      extensionManager.installedProviders = [
        { value: 'movieBoxWeb', version: '1.0.0' },
        { value: 'drive', version: '2.28' },
      ];
      jest.spyOn(extensionManager, 'initialize').mockResolvedValue();
      jest.spyOn(extensionManager, 'fetchManifest').mockResolvedValue([
        { value: 'movieBoxWeb', version: '1.4' },
        { value: 'drive', version: '2.28' },
      ]);

      const infos = await updateProvidersService.checkForUpdates();

      expect(extensionManager.fetchManifest).toHaveBeenCalledWith(true);
      const movieBox = infos.find(i => i.provider.value === 'movieBoxWeb');
      const drive = infos.find(i => i.provider.value === 'drive');
      expect(movieBox.hasUpdate).toBe(true);
      expect(movieBox.currentVersion).toBe('1.0.0');
      expect(movieBox.newVersion).toBe('1.4');
      expect(drive.hasUpdate).toBe(false);
    });

    test('returns [] when the manifest fetch fails', async () => {
      jest.spyOn(extensionManager, 'initialize').mockResolvedValue();
      jest.spyOn(extensionManager, 'fetchManifest').mockRejectedValue(new Error('network down'));

      const infos = await updateProvidersService.checkForUpdates();
      expect(infos).toEqual([]);
    });
  });

  describe('checkForUpdatesAndAutoUpdate', () => {
    test('auto-updates providers that have a newer version', async () => {
      jest.spyOn(updateProvidersService, 'checkForUpdates').mockResolvedValue([
        { provider: { value: 'movieBoxWeb', version: '1.4', display_name: 'MovieBox Web' }, currentVersion: '1.0.0', newVersion: '1.4', hasUpdate: true },
        { provider: { value: 'drive', version: '2.28', display_name: 'MoviesDrive' }, currentVersion: '2.28', newVersion: '2.28', hasUpdate: false },
      ]);
      const updateSpy = jest.spyOn(extensionManager, 'updateProvider').mockResolvedValue(true);

      await updateProvidersService.checkForUpdatesAndAutoUpdate();

      expect(updateSpy).toHaveBeenCalledTimes(1);
      expect(updateSpy.mock.calls[0][0].value).toBe('movieBoxWeb');
      expect(showUpdateComplete).toHaveBeenCalledWith(
        'Providers Updated Successfully',
        expect.stringContaining('MovieBox Web'),
      );
    });

    test('does nothing when no updates are available', async () => {
      jest.spyOn(updateProvidersService, 'checkForUpdates').mockResolvedValue([
        { provider: { value: 'drive', version: '2.28' }, currentVersion: '2.28', newVersion: '2.28', hasUpdate: false },
      ]);
      const updateSpy = jest.spyOn(extensionManager, 'updateProvider').mockResolvedValue(true);

      await updateProvidersService.checkForUpdatesAndAutoUpdate();

      expect(updateSpy).not.toHaveBeenCalled();
      expect(showUpdateProgress).not.toHaveBeenCalled();
    });
  });

  describe('updateProviders', () => {
    test('counts failed downloads separately and still finishes', async () => {
      extensionManager.updateProvider = jest.fn()
        .mockResolvedValueOnce(true)
        .mockRejectedValueOnce(new Error('404'));

      const result = await updateProvidersService.updateProviders([
        { value: 'a', display_name: 'A', version: '2.0' },
        { value: 'b', display_name: 'B', version: '3.0' },
      ]);

      expect(result.updated.map(p => p.value)).toEqual(['a']);
      expect(result.failed.map(p => p.value)).toEqual(['b']);
      expect(showUpdateComplete).toHaveBeenCalledWith(
        'Providers Update Complete',
        expect.stringContaining('1 failed'),
      );
    });

    test('is re-entrant safe while an update run is in progress', async () => {
      let releaseFirst;
      extensionManager.updateProvider = jest.fn(() => new Promise(resolve => { releaseFirst = resolve; }));

      const first = updateProvidersService.updateProviders([{ value: 'a', display_name: 'A' }]);
      const second = await updateProvidersService.updateProviders([{ value: 'b', display_name: 'B' }]);

      expect(second.updated).toEqual([]);
      releaseFirst();
      const firstResult = await first;
      expect(firstResult.updated.map(p => p.value)).toEqual(['a']);
    });
  });
});
