/**
 * System notifications for the provider auto-update flow (Vega parity).
 * Vega uses notifee with an "Updating Providers" progress notification and a
 * completion notification. Everything here is guarded: notification failures
 * must never break the update itself (permission denied on Android 13+
 * without POST_NOTIFICATIONS, missing native module, etc.).
 */
import notifee, { AndroidImportance } from '@notifee/react-native';

const CHANNEL_ID = 'adm_provider_updates';
const PROGRESS_NOTIFICATION_ID = 'adm-update-progress';
const COMPLETE_NOTIFICATION_ID = 'adm-providers-updated';

let channelReady = false;
let permissionRequested = false;

const ensureChannel = async () => {
    if (channelReady) return;
    try {
        await notifee.createChannel({
            id: CHANNEL_ID,
            name: 'Provider Updates',
            importance: AndroidImportance.DEFAULT,
        });
        channelReady = true;
    } catch (_) { }
};

// Android 13+ drops notifications without a runtime POST_NOTIFICATIONS grant.
// Request once right before the first notification (Vega Notification.ts
// parity — displayUpdateNotification calls notifee.requestPermission()).
const ensurePermission = async () => {
    if (permissionRequested) return;
    permissionRequested = true;
    try {
        await notifee.requestPermission();
    } catch (_) { }
};

export const showUpdateProgress = async (title, body) => {
    try {
        await ensurePermission();
        await ensureChannel();
        await notifee.displayNotification({
            id: PROGRESS_NOTIFICATION_ID,
            title,
            body,
            android: {
                channelId: CHANNEL_ID,
                smallIcon: 'ic_launcher',
                ongoing: true,
                progress: { indeterminate: true },
            },
        });
    } catch (_) { }
};

export const cancelUpdateProgress = async () => {
    try {
        await notifee.cancelNotification(PROGRESS_NOTIFICATION_ID);
    } catch (_) { }
};

export const showUpdateComplete = async (title, body) => {
    try {
        await cancelUpdateProgress();
        await ensurePermission();
        await ensureChannel();
        await notifee.displayNotification({
            id: COMPLETE_NOTIFICATION_ID,
            title,
            body,
            android: {
                channelId: CHANNEL_ID,
                smallIcon: 'ic_launcher',
                autoCancel: true,
            },
        });
    } catch (_) { }
};
