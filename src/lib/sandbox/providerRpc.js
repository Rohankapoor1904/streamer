import * as Crypto from 'expo-crypto';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { openWebView } from '../../utils/wafResolver';
import { bytesToBase64 } from './base64';
import { providerFetch } from './providerFetch';
import { validateProviderUrl } from './urlGuard';
import { ensureJarHydrated, getJarCookieMap, providerAuthor } from './providerCookieJar';

const MAX_KV_KEY_LENGTH = 256;
const MAX_KV_VALUE_BYTES = 1_000_000;

let baseUrlResolver = null;

export const setBaseUrlResolver = (resolver) => {
  baseUrlResolver = resolver;
};

export const getScopedKvKey = (providerValue, key, author = 'default') => {
  const safeAuthor = providerAuthor(author);
  return `@adm_kv_${safeAuthor}_${providerValue}:${key}`;
};

export const getProviderKvPrefix = (providerValue, author = 'default') => {
  const safeAuthor = providerAuthor(author);
  return `@adm_kv_${safeAuthor}_${providerValue}:`;
};

const validateKvKey = (key) => {
  if (typeof key !== 'string' || !key.trim() || key.length > MAX_KV_KEY_LENGTH) {
    throw new Error(
      `Invalid KV key: must be a non-empty string <= ${MAX_KV_KEY_LENGTH} characters`,
    );
  }
  return key;
};

const handleKvGet = async (providerValue, args, author = 'default') => {
  const key = validateKvKey(args?.key);
  const scopedKey = getScopedKvKey(providerValue, key, author);
  try {
    const raw = await AsyncStorage.getItem(scopedKey);
    if (raw === undefined || raw === null) {
      return undefined;
    }
    try {
      return JSON.parse(raw);
    } catch {
      return raw;
    }
  } catch {
    return undefined;
  }
};

const handleKvSet = async (providerValue, args, author = 'default') => {
  const key = validateKvKey(args?.key);
  const scopedKey = getScopedKvKey(providerValue, key, author);
  const value = args?.value;
  if (value === undefined) {
    await AsyncStorage.removeItem(scopedKey);
    return;
  }
  const serialized = JSON.stringify(value);
  if (serialized === undefined) {
    throw new Error('KV value must be JSON-serializable');
  }
  if (serialized.length > MAX_KV_VALUE_BYTES) {
    throw new Error(`KV value exceeds limit of ${MAX_KV_VALUE_BYTES} bytes`);
  }
  await AsyncStorage.setItem(scopedKey, serialized);
};

const handleKvDelete = async (providerValue, args, author = 'default') => {
  const key = validateKvKey(args?.key);
  const scopedKey = getScopedKvKey(providerValue, key, author);
  try {
    const raw = await AsyncStorage.getItem(scopedKey);
    await AsyncStorage.removeItem(scopedKey);
    return raw !== null;
  } catch {
    return false;
  }
};

const handleKvKeys = async (providerValue, author = 'default') => {
  try {
    const allKeys = await AsyncStorage.getAllKeys();
    const prefix = getProviderKvPrefix(providerValue, author);
    return allKeys
      .filter(k => k.startsWith(prefix))
      .map(k => k.slice(prefix.length));
  } catch {
    return [];
  }
};

const handleKvClear = async (providerValue, author = 'default') => {
  const keys = await handleKvKeys(providerValue, author);
  for (const k of keys) {
    await AsyncStorage.removeItem(getScopedKvKey(providerValue, k, author));
  }
};

const digestAlgorithms = {
  MD5: Crypto.CryptoDigestAlgorithm.MD5,
  'SHA-1': Crypto.CryptoDigestAlgorithm.SHA1,
  'SHA-256': Crypto.CryptoDigestAlgorithm.SHA256,
  'SHA-384': Crypto.CryptoDigestAlgorithm.SHA384,
  'SHA-512': Crypto.CryptoDigestAlgorithm.SHA512,
};

const MAX_DIGEST_INPUT = 5 * 1024 * 1024;
const MAX_RANDOM_BYTES = 1024;

const handleCrypto = async (args) => {
  const method = String(args?.method ?? '');

  if (method === 'digestStringAsync') {
    const data = String(args?.data ?? '');
    if (data.length > MAX_DIGEST_INPUT) {
      throw new Error('Digest input is too large');
    }
    const algorithm = digestAlgorithms[String(args?.algorithm ?? 'SHA-256')];
    if (!algorithm) {
      throw new Error(`Unsupported digest algorithm: ${args?.algorithm}`);
    }
    return Crypto.digestStringAsync(algorithm, data, args?.options);
  }

  if (method === 'getRandomBytesAsync') {
    const byteCount = Number(args?.byteCount ?? 0);
    if (!Number.isInteger(byteCount) || byteCount <= 0) {
      throw new Error('byteCount must be a positive integer');
    }
    if (byteCount > MAX_RANDOM_BYTES) {
      throw new Error('byteCount is too large');
    }
    const bytes = await Crypto.getRandomBytesAsync(byteCount);
    return bytesToBase64(bytes);
  }

  throw new Error(`Unsupported crypto method: ${method}`);
};

const handleOpenWebView = async (providerValue, args, author = 'default') => {
  const url = validateProviderUrl(args?.url);
  const options = args?.options;

  const result = await openWebView(url.toString(), { ...(options || {}), author });
  return { ...result, cookie: result.cookies };
};

export const handleProviderRpc = async (providerValue, operation, args, signal = null, author = 'default') => {
  switch (operation) {
    case 'fetch':
      return providerFetch(
        author,
        args?.url,
        args?.init ?? {
          headers: [],
          body: { kind: 'none' },
        },
        signal,
      );

    case 'getBaseUrl': {
      const targetVal = String(args?.providerValue ?? providerValue);
      if (typeof baseUrlResolver === 'function') {
        const resolved = await baseUrlResolver(targetVal);
        if (resolved) return resolved;
      }
      return '';
    }

    case 'getCookies':
      await ensureJarHydrated(author);
      return getJarCookieMap(author, validateProviderUrl(args?.url).toString());

    case 'openWebView':
      return handleOpenWebView(providerValue, args, author);

    case 'crypto':
      return handleCrypto(args);

    case 'kvGet':
      return handleKvGet(providerValue, args, author);

    case 'kvSet':
      return handleKvSet(providerValue, args, author);

    case 'kvDelete':
      return handleKvDelete(providerValue, args, author);

    case 'kvKeys':
      return handleKvKeys(providerValue, author);

    case 'kvClear':
      return handleKvClear(providerValue, author);

    default:
      throw new Error(`Unsupported provider operation: ${operation}`);
  }
};
