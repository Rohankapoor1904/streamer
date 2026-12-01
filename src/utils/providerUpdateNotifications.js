/**
 * System notifications for the provider auto-update flow (Vega parity).
 * Vega uses notifee with an "Updating Providers" progress notification and a
 * completion notification. Everything here is guarded: notification failures
 * must never break the update itself (permission denied on Android 13+
 * without POST_NOTIFICATIONS, missing native module, etc.).
 */
import notifee, { AndroidImportance } from '@notifee/react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';

const CHANNEL_ID = 'adm_provider_updates';
const PROGRESS_NOTIFICATION_ID = 'adm-update-progress';
const COMPLETE_NOTIFICATION_ID = 'adm-providers-updated';
const ONBOARDING_COMPLETED_KEY = '@adm_onboarding_completed';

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
// Defer requesting permission until onboarding is complete so the system prompt
// never interrupts the user on the first onboarding slide.
const ensurePermission = async () => {
    if (permissionRequested) return true;
    try {
        const onboarded = await AsyncStorage.getItem(ONBOARDING_COMPLETED_KEY).catch(() => null);
        if (onboarded !== 'true') {
            return false;
        }
        permissionRequested = true;
        await notifee.requestPermission();
        return true;
    } catch (_) {
        return false;
    }
};

export const showUpdateProgress = async (title, body) => {
    try {
        const canNotify = await ensurePermission();
        if (!canNotify) return;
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
        const canNotify = await ensurePermission();
        if (!canNotify) return;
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
