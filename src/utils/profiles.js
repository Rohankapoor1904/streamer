/**
 * Profiles & Kids Mode PIN Lock store.
 * Supports switching between profiles (e.g. Default / Kids), setting a 4-digit
 * PIN to exit Kids mode, and filtering mature content when Kids mode is active.
 */
import { useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Crypto from 'expo-crypto';

const PROFILES_KEY = '@adm_profiles_v1';
const ACTIVE_PROFILE_KEY = '@adm_active_profile_v1';
const PIN_HASH_KEY = '@adm_kids_pin_hash_v1';
const PIN_SALT_KEY = '@adm_kids_pin_salt_v1';

export const DEFAULT_PROFILES = [
  { id: 'default', name: 'Main Profile', isKids: false, avatar: '🎬' },
  { id: 'kids', name: 'Kids', isKids: true, avatar: '🧸' },
];

const MATURE_CERTIFICATIONS = new Set([
  'r', 'nc-17', 'nc17', 'tv-ma', 'x', 'xxx', '18+', '18', 'a', 'adult',
]);
const MATURE_GENRES = new Set(['erotica', 'adult']);

let state = {
  profiles: DEFAULT_PROFILES,
  activeId: 'default',
  hasPin: false,
  hydrated: false,
};
const listeners = new Set();

const notify = () => {
  const snapshot = {
    profiles: state.profiles,
    activeId: state.activeId,
    activeProfile: state.profiles.find((p) => p.id === state.activeId) || state.profiles[0],
    hasPin: state.hasPin,
    hydrated: state.hydrated,
  };
  listeners.forEach((fn) => {
    try { fn(snapshot); } catch (_) {}
  });
};

const getOrCreatePinSalt = async () => {
  try {
    const existing = await AsyncStorage.getItem(PIN_SALT_KEY);
    if (existing) return existing;
    let salt = '';
    if (Crypto && typeof Crypto.getRandomBytesAsync === 'function') {
      const bytes = await Crypto.getRandomBytesAsync(16);
      salt = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    }
    if (!salt) {
      salt = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 14)}`;
    }
    await AsyncStorage.setItem(PIN_SALT_KEY, salt);
    return salt;
  } catch (_) {
    return 'adm_pin_v1';
  }
};

export const hashPin = async (pin, explicitSalt = null) => {
  const clean = String(pin || '').trim();
  if (!/^\d{4,8}$/.test(clean)) {
    throw new Error('PIN must be 4 to 8 digits');
  }
  const salt = explicitSalt || await getOrCreatePinSalt();
  const salted = `${clean}:${salt}`;
  if (Crypto && typeof Crypto.digestStringAsync === 'function') {
    const digest = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, salted);
    if (typeof digest === 'string' && digest.length > 0) {
      return digest;
    }
  }
  // Multi-round stretched arithmetic fallback when native crypto is unavailable
  let acc1 = 2166136261;
  let acc2 = 0x811c9dc5;
  for (let round = 0; round < 2048; round++) {
    const roundInput = `${round}:${salted}:${acc1}:${acc2}`;
    for (let i = 0; i < roundInput.length; i++) {
      acc1 = (acc1 * 16777619 + roundInput.charCodeAt(i)) % 4294967291;
      acc2 = (acc2 * 16777619 + roundInput.charCodeAt(i) + round) % 4294967279;
    }
  }
  return `h2:${acc1.toString(16)}_${acc2.toString(16)}`;
};

export const hydrateProfiles = async () => {
  if (state.hydrated) return state;
  let readOk = false;
  try {
    const [rawProfiles, rawActive, rawPin] = await Promise.all([
      AsyncStorage.getItem(PROFILES_KEY),
      AsyncStorage.getItem(ACTIVE_PROFILE_KEY),
      AsyncStorage.getItem(PIN_HASH_KEY),
    ]);
    if (rawProfiles) {
      const parsed = JSON.parse(rawProfiles);
      if (Array.isArray(parsed) && parsed.length > 0) {
        state.profiles = parsed;
      }
    }
    if (rawActive && state.profiles.some((p) => p.id === rawActive)) {
      state.activeId = rawActive;
    }
    state.hasPin = Boolean(rawPin);
    readOk = true;
  } catch (_) {}
  if (readOk) {
    state.hydrated = true;
  }
  notify();
  return state;
};

export const setKidsPin = async (pin) => {
  await hydrateProfiles();
  const hashed = await hashPin(pin);
  await AsyncStorage.setItem(PIN_HASH_KEY, hashed);
  state.hasPin = true;
  notify();
};

export const clearKidsPin = async (currentPin) => {
  await hydrateProfiles();
  const ok = await verifyKidsPin(currentPin);
  if (!ok) return false;
  await AsyncStorage.removeItem(PIN_HASH_KEY);
  state.hasPin = false;
  notify();
  return true;
};

export const verifyKidsPin = async (pin) => {
  const stored = await AsyncStorage.getItem(PIN_HASH_KEY);
  if (!stored) return true;
  try {
    const salt = await AsyncStorage.getItem(PIN_SALT_KEY);
    if (salt) {
      const hashed = await hashPin(pin, salt);
      if (hashed === stored) return true;
    }
    // Backwards compatibility for legacy static-salt PIN hashes
    const legacyHash = await hashPin(pin, 'adm_pin_v1');
    return legacyHash === stored;
  } catch (_) {
    return false;
  }
};

export const switchProfile = async (targetId, pin = '') => {
  await hydrateProfiles();
  const current = state.profiles.find((p) => p.id === state.activeId) || state.profiles[0];
  const next = state.profiles.find((p) => p.id === targetId);
  if (!next) throw new Error('Profile not found');

  // Exiting Kids mode fails closed if hydration couldn't confirm PIN absence
  const requiresPinCheck = current?.isKids && !next.isKids && (state.hasPin || !state.hydrated);
  if (requiresPinCheck) {
    const ok = await verifyKidsPin(pin);
    if (!ok) {
      throw new Error('Incorrect PIN');
    }
  }
  state.activeId = next.id;
  await AsyncStorage.setItem(ACTIVE_PROFILE_KEY, next.id).catch(() => {});
  notify();
  return next;
};

export const addProfile = async ({ name, isKids = false, avatar = '👤' }) => {
  const cleanName = String(name || '').trim();
  if (!cleanName) throw new Error('Profile name is required');
  const newProfile = {
    id: `prof_${Date.now()}`,
    name: cleanName.slice(0, 24),
    isKids: Boolean(isKids),
    avatar,
  };
  state.profiles = [...state.profiles, newProfile];
  await AsyncStorage.setItem(PROFILES_KEY, JSON.stringify(state.profiles)).catch(() => {});
  notify();
  return newProfile;
};

export const isKidsSafeItem = (item, activeProfile) => {
  if (!activeProfile?.isKids || !item) return true;
  if (item.adult === true) return false;
  const cert = String(item.certification || item.rating || item.mpaa || '').trim().toLowerCase();
  if (cert && MATURE_CERTIFICATIONS.has(cert)) return false;
  const genres = Array.isArray(item.genres) ? item.genres : Array.isArray(item.genre) ? item.genre : [];
  for (let i = 0; i < genres.length; i++) {
    if (MATURE_GENRES.has(String(genres[i] || '').trim().toLowerCase())) return false;
  }
  return true;
};

export const getActiveProfile = () =>
  state.profiles.find((p) => p.id === state.activeId) || state.profiles[0];

export const useProfiles = () => {
  const [snap, setSnap] = useState(() => ({
    profiles: state.profiles,
    activeId: state.activeId,
    activeProfile: getActiveProfile(),
    hasPin: state.hasPin,
    hydrated: state.hydrated,
  }));
  useEffect(() => {
    const listener = (next) => setSnap(next);
    listeners.add(listener);
    if (!state.hydrated) {
      void hydrateProfiles();
    }
    return () => {
      listeners.delete(listener);
    };
  }, []);
  return {
    ...snap,
    switchProfile,
    addProfile,
    setKidsPin,
    clearKidsPin,
    verifyKidsPin,
  };
};
