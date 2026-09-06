/**
 * Provider auto-update service — port of Vega's
 * src/lib/services/UpdateProviders.ts.
 *
 * At app startup (and every 6 hours afterwards) it fetches the live provider
 * repo manifest, compares per-provider versions against the installed
 * records, and automatically downloads updated module code. Users are
 * notified via a system notification when providers are refreshed.
 */
import { extensionManager } from './ExtensionManager';
import {
    showUpdateProgress,
    showUpdateComplete,
} from './providerUpdateNotifications';

class UpdateProvidersService {
    isUpdating = false;
    updateCheckInterval = null;
    updateCheckIntervalMs = 6 * 60 * 60 * 1000;

    /**
     * Fetch the live repo manifest and diff it against the previously
     * installed provider records. adm's fetchManifest replaces
     * installedProviders with the live manifest, so the pre-fetch snapshot is
     * what we diff against.
     */
    async checkForUpdates(force = true) {
        try {
            await extensionManager.initialize();

            const previous = (extensionManager.installedProviders || []).map(p => ({ ...p }));
            const available = await extensionManager.fetchManifest(force);
            if (!Array.isArray(available)) return [];

            return available.map(availableProvider => {
                const prev = previous.find(p => p.value === availableProvider.value);
                const currentVersion = prev?.version || '0';
                const newVersion = availableProvider.version || '1.0.0';
                return {
                    provider: availableProvider,
                    currentVersion,
                    newVersion,
                    hasUpdate: this.isNewerVersion(newVersion, currentVersion),
                };
            });
        } catch (error) {
            console.warn('[UpdateProviders] Error checking for updates:', error?.message || error);
            return [];
        }
    }

    /**
     * Update the given providers sequentially (Vega parity: one provider at a
     * time keeps the module download burst small on slow networks).
     */
    async updateProviders(providers, options = {}) {
        if (this.isUpdating || !Array.isArray(providers) || providers.length === 0) {
            return { updated: [], failed: [] };
        }

        const shouldNotify = options.showNotifications ?? true;
        this.isUpdating = true;
        const updated = [];
        const failed = [];

        try {
            if (shouldNotify) {
                await showUpdateProgress(
                    'Updating Providers',
                    `Updating ${providers.length} provider${providers.length > 1 ? 's' : ''}...`,
                );
            }

            for (const provider of providers) {
                try {
                    await extensionManager.updateProvider(provider);
                    updated.push(provider);
                } catch (error) {
                    console.warn(`[UpdateProviders] Failed to update ${provider.display_name || provider.value}:`, error?.message || error);
                    failed.push(provider);
                }
            }

            if (updated.length > 0 && shouldNotify) {
                let title = '';
                let body = '';
                if (failed.length === 0) {
                    title = 'Providers Updated Successfully';
                    body = `${updated.length} provider${updated.length > 1 ? 's' : ''} updated: ${updated.map(p => p.display_name).join(', ')}`;
                } else {
                    title = 'Providers Update Complete';
                    body = `${updated.length} updated, ${failed.length} failed`;
                }
                await showUpdateComplete(title, body);
            }

            return { updated, failed };
        } finally {
            this.isUpdating = false;
        }
    }

    /**
     * Check for updates and automatically start updating if any are available.
     */
    async checkForUpdatesAndAutoUpdate() {
        const updateInfos = await this.checkForUpdates();
        const availableUpdates = updateInfos.filter(info => info.hasUpdate);
        if (availableUpdates.length > 0) {
            console.log(`[UpdateProviders] ${availableUpdates.length} provider update(s) available: ${availableUpdates.map(u => `${u.provider.value}@${u.newVersion}`).join(', ')}`);
            const providersToUpdate = availableUpdates.map(update => update.provider);
            await this.updateProviders(providersToUpdate, { showNotifications: true });
        }
        return updateInfos;
    }

    /**
     * Start automatic update checking — fires immediately and then every 6
     * hours while the app is alive (Vega App.tsx startup parity).
     */
    startAutomaticUpdateCheck() {
        if (this.updateCheckInterval) {
            clearInterval(this.updateCheckInterval);
        }

        this.checkForUpdatesAndAutoUpdate().catch(error => {
            console.warn('[UpdateProviders] Automatic provider update check failed:', error?.message || error);
        });

        this.updateCheckInterval = setInterval(() => {
            this.checkForUpdatesAndAutoUpdate().catch(error => {
                console.warn('[UpdateProviders] Scheduled provider update check failed:', error?.message || error);
            });
        }, this.updateCheckIntervalMs);
    }

    stopAutomaticUpdateCheck() {
        if (this.updateCheckInterval) {
            clearInterval(this.updateCheckInterval);
            this.updateCheckInterval = null;
        }
    }

    /**
     * Numeric segment compare — port of Vega's isNewerVersion ("1.4" > "1.0.0").
     */
    isNewerVersion(newVersion, currentVersion) {
        if (!newVersion || typeof newVersion !== 'string') return false;
        const parseVersion = (version) => String(version || '').split('.').map(part => parseInt(part, 10) || 0);
        const newParts = parseVersion(newVersion);
        const currentParts = parseVersion(currentVersion);

        for (let i = 0; i < Math.max(newParts.length, currentParts.length); i++) {
            const newPart = newParts[i] || 0;
            const currentPart = currentParts[i] || 0;
            if (newPart > currentPart) return true;
            if (newPart < currentPart) return false;
        }
        return false;
    }
}

export const updateProvidersService = new UpdateProvidersService();
