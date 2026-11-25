/**
 * Lightweight English / Hindi UI localization (i18n) store.
 * Defaults to English ('en') so existing UI and tests stay identical;
 * switching to 'hi' updates subscribed screens immediately and persists.
 */
import { useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';

const UI_LANG_KEY = '@adm_ui_lang_v1';

export const UI_LANGUAGES = [
  { code: 'en', label: 'English', nativeLabel: 'English' },
  { code: 'hi', label: 'Hindi', nativeLabel: 'हिन्दी (Hindi)' },
];

export const TRANSLATIONS = {
  en: {
    settings: 'Settings',
    appearanceTheme: 'Appearance & Theme',
    downloads: 'Downloads',
    audioPreference: 'Audio Preference',
    torrentGateway: 'Torrent Gateway',
    backupRestore: 'Backup & Restore',
    developerTools: 'Developer Tools',
    appUpdates: 'APP UPDATES',
    languageSection: 'App Language',
    profilesSection: 'Profiles & Kids Lock',
    notificationsSection: 'Notifications',
    newEpisodeAlerts: 'New Episode Alerts',
    newEpisodeAlertsHint: 'Notify when liked series air a new episode',
    downloadScheduler: 'Download Schedule',
    downloadSchedulerHint: 'Only download during selected hours',
    wifiOnly: 'Wi-Fi Only',
    autoRetry: 'Auto retry on failure',
    lowStorageWarning: 'Low storage warning',
    maxConcurrent: 'Max concurrent',
    createBackup: 'Create Backup',
    restoreBackup: 'Restore Backup',
    tabDiscover: 'Discover',
    tabDownloads: 'Downloads',
    tabLibrary: 'Library',
    tabAddons: 'Addons',
    tabSettings: 'Settings',
    activeProfile: 'Active Profile',
    kidsModeBadge: 'KIDS',
    pinLock: 'Kids Mode PIN Lock',
  },
  hi: {
    settings: 'सेटिंग्स',
    appearanceTheme: 'थीम और रंग',
    downloads: 'डाउनलोड्स',
    audioPreference: 'ऑडियो भाषा',
    torrentGateway: 'टोरेंट गेटवे',
    backupRestore: 'बैकअप और रीस्टोर',
    developerTools: 'डेवलपर टूल्स',
    appUpdates: 'ऐप अपडेट्स',
    languageSection: 'ऐप की भाषा',
    profilesSection: 'प्रोफ़ाइल और किड्स लॉक',
    notificationsSection: 'सूचनाएं',
    newEpisodeAlerts: 'नए एपिसोड अलर्ट',
    newEpisodeAlertsHint: 'पसंदीदा सीरीज़ का नया एपिसोड आने पर बताएं',
    downloadScheduler: 'डाउनलोड शेड्यूल',
    downloadSchedulerHint: 'केवल चुने हुए समय में डाउनलोड करें',
    wifiOnly: 'केवल Wi-Fi पर',
    autoRetry: 'फेल होने पर फिर कोशिश करें',
    lowStorageWarning: 'कम स्टोरेज चेतावनी',
    maxConcurrent: 'एक साथ अधिकतम डाउनलोड',
    createBackup: 'बैकअप बनाएं',
    restoreBackup: 'बैकअप रीस्टोर करें',
    tabDiscover: 'खोजें',
    tabDownloads: 'डाउनलोड',
    tabLibrary: 'लाइब्रेरी',
    tabAddons: 'एडॉन्स',
    tabSettings: 'सेटिंग्स',
    activeProfile: 'सक्रिय प्रोफ़ाइल',
    kidsModeBadge: 'किड्स',
    pinLock: 'किड्स मोड पिन लॉक',
  },
};

let currentLang = 'en';
let hydrated = false;
const listeners = new Set();

const notify = () => {
  listeners.forEach((fn) => {
    try { fn(currentLang); } catch (_) {}
  });
};

export const hydrateUiLanguage = async () => {
  if (hydrated) return currentLang;
  hydrated = true;
  try {
    const saved = await AsyncStorage.getItem(UI_LANG_KEY);
    if (saved === 'en' || saved === 'hi') {
      currentLang = saved;
      notify();
    }
  } catch (_) {}
  return currentLang;
};

export const getUiLanguage = () => currentLang;

export const setUiLanguage = async (lang) => {
  const next = lang === 'hi' ? 'hi' : 'en';
  currentLang = next;
  hydrated = true;
  notify();
  try {
    await AsyncStorage.setItem(UI_LANG_KEY, next);
  } catch (_) {}
  return next;
};

export const translate = (key, lang = currentLang) => {
  const table = TRANSLATIONS[lang] || TRANSLATIONS.en;
  return table[key] || TRANSLATIONS.en[key] || key;
};

export const useTranslation = () => {
  const [lang, setLang] = useState(currentLang);
  useEffect(() => {
    const listener = (next) => setLang(next);
    listeners.add(listener);
    if (!hydrated) {
      void hydrateUiLanguage();
    }
    return () => {
      listeners.delete(listener);
    };
  }, []);
  return {
    lang,
    setLanguage: setUiLanguage,
    t: (key) => translate(key, lang),
  };
};
