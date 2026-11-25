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

export const hashPin = async (pin) => {
  const clean = String(pin || '').trim();
  if (!/^\d{4,8}$/.test(clean)) {
    throw new Error('PIN must be 4 to 8 digits');
  }
  const salted = `${clean}:adm_pin_v1`;
  if (Crypto && typeof Crypto.digestStringAsync === 'function') {
    const digest = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, salted);
    if (typeof digest === 'string' && digest.length > 0) {
      return digest;
    }
  }
  // Arithmetic fallback hash when native crypto is unavailable
  let acc = 2166136261;
  for (let i = 0; i < salted.length; i++) {
    acc = (acc * 16777619 + salted.charCodeAt(i)) % 4294967291;
  }
  return `h:${acc.toString(16)}`;
};

export const hydrateProfiles = async () => {
  if (state.hydrated) return state;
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
  } catch (_) {}
  state.hydrated = true;
  notify();
  return state;
};

export const setKidsPin = async (pin) => {
  const hashed = await hashPin(pin);
  await AsyncStorage.setItem(PIN_HASH_KEY, hashed);
  state.hasPin = true;
  notify();
};

export const clearKidsPin = async (currentPin) => {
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
    const hashed = await hashPin(pin);
    return hashed === stored;
  } catch (_) {
    return false;
  }
};

export const switchProfile = async (targetId, pin = '') => {
  const current = state.profiles.find((p) => p.id === state.activeId) || state.profiles[0];
  const next = state.profiles.find((p) => p.id === targetId);
  if (!next) throw new Error('Profile not found');

  // Exiting Kids mode requires verifying the PIN when one is configured
  if (current?.isKids && !next.isKids && state.hasPin) {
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
