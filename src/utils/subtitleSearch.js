/**
 * Online subtitle search & download helper (OpenSubtitles via Stremio v3 addon
 * with legacy OpenSubtitles REST fallback for title queries).
 */
import * as FileSystem from 'expo-file-system/legacy';

export const SUBTITLE_LANGUAGES = [
  { id: 'eng', label: 'English' },
  { id: 'hin', label: 'Hindi' },
  { id: 'spa', label: 'Spanish' },
  { id: 'fre', label: 'French' },
  { id: 'ger', label: 'German' },
  { id: 'ita', label: 'Italian' },
  { id: 'por', label: 'Portuguese' },
  { id: 'rus', label: 'Russian' },
  { id: 'jpn', label: 'Japanese' },
  { id: 'kor', label: 'Korean' },
  { id: 'ara', label: 'Arabic' },
  { id: 'all', label: 'All Languages' },
];

const STREMIO_OPENSUBTITLES_BASE = 'https://opensubtitles-v3.strem.io/subtitles';
const REST_OPENSUBTITLES_BASE = 'https://rest.opensubtitles.org/search';
const SEARCH_TIMEOUT_MS = 12000;
const MAX_SUBTITLE_BYTES = 5 * 1024 * 1024;

const normalizeSubtitleUrl = (raw) => {
  if (typeof raw !== 'string') return '';
  let url = raw.trim();
  if (!url) return '';
  if (url.startsWith('//')) url = `https:${url}`;
  if (/^http:\/\//i.test(url)) url = url.replace(/^http:\/\//i, 'https://');
  if (!/^https:\/\//i.test(url)) return '';
  // OpenSubtitles REST returns .gz URLs; dropping .gz fetches plain .srt
  if (/\.gz$/i.test(url)) url = url.slice(0, -3);
  return url;
};

const fetchJsonWithTimeout = async (url, headers = {}) => {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => { try { controller.abort(); } catch (_) {} }, SEARCH_TIMEOUT_MS) : null;
  try {
    const res = await fetch(url, {
      method: 'GET',
      headers,
      signal: controller?.signal,
    });
    if (!res.ok) {
      throw new Error(`Subtitle search failed (${res.status})`);
    }
    return await res.json();
  } finally {
    if (timer) clearTimeout(timer);
  }
};

const mapStremioResults = (subtitles, lang) => {
  if (!Array.isArray(subtitles)) return [];
  const wanted = lang && lang !== 'all' ? lang.toLowerCase() : null;
  const out = [];
  for (let i = 0; i < subtitles.length; i++) {
    const item = subtitles[i];
    if (!item) continue;
    const itemLang = String(item.lang || '').toLowerCase();
    if (wanted && itemLang && itemLang !== wanted) continue;
    const url = normalizeSubtitleUrl(item.url);
    if (!url) continue;
    out.push({
      id: String(item.id || `${i}-${url}`),
      title: String(item.SubFileName || item.title || `OpenSubtitles (${itemLang || 'sub'})`).trim(),
      language: itemLang || 'sub',
      detail: item.SubEncoding ? `OpenSubtitles • ${item.SubEncoding}` : 'OpenSubtitles',
      url,
      format: /\.vtt(\?|$)/i.test(url) ? 'vtt' : 'srt',
    });
  }
  return out;
};

const mapRestResults = (items) => {
  if (!Array.isArray(items)) return [];
  const out = [];
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (!item) continue;
    const url = normalizeSubtitleUrl(item.SubDownloadLink);
    if (!url) continue;
    const title = String(item.SubFileName || item.MovieName || 'Untitled subtitle').trim();
    const detailParts = [item.InfoReleaseGroup, item.UserNickName, item.SubFormat].filter(Boolean);
    out.push({
      id: String(item.IDSubtitleFile || `${i}-${url}`),
      title,
      language: String(item.ISO639 || item.SubLanguageID || 'sub').toLowerCase(),
      detail: detailParts.join(' · ') || 'OpenSubtitles',
      url,
      format: String(item.SubFormat || 'srt').toLowerCase() === 'vtt' ? 'vtt' : 'srt',
    });
  }
  return out;
};

/**
 * Searches OpenSubtitles for subtitles matching an IMDb ID and/or title query.
 */
export const searchOnlineSubtitles = async ({
  imdbId = '',
  query = '',
  isSeries = false,
  season = null,
  episode = null,
  lang = 'eng',
} = {}) => {
  const imdbMatch = typeof imdbId === 'string' ? imdbId.trim().match(/^(tt\d+)/i) : null;
  const cleanImdb = imdbMatch ? imdbMatch[1] : '';
  const cleanQuery = typeof query === 'string' ? query.trim() : '';

  // 1. Prefer Stremio OpenSubtitles v3 whenever a valid IMDb ID is known (even if query is pre-filled with the media title).
  if (cleanImdb) {
    try {
      const targetId = isSeries && season && episode
        ? `${cleanImdb}:${Number(season)}:${Number(episode)}`
        : cleanImdb;
      const stremioType = isSeries ? 'series' : 'movie';
      const data = await fetchJsonWithTimeout(`${STREMIO_OPENSUBTITLES_BASE}/${stremioType}/${encodeURIComponent(targetId)}.json`);
      const mapped = mapStremioResults(data?.subtitles, lang);
      if (mapped.length > 0) return mapped.slice(0, 30);
    } catch (_) {
      // Fall through to OpenSubtitles REST search
    }
  }

  // 2. Fallback / custom text search via OpenSubtitles REST API
  const searchTerm = cleanQuery || cleanImdb;
  if (!searchTerm) return [];
  const isImdbSearch = /^tt\d+$/i.test(searchTerm);
  const parts = [];
  if (isSeries && episode) parts.push(`episode-${Number(episode)}`);
  parts.push(isImdbSearch ? `imdbid-${searchTerm.slice(2)}` : `query-${encodeURIComponent(searchTerm.toLowerCase())}`);
  if (isSeries && season) parts.push(`season-${Number(season)}`);
  if (lang && lang !== 'all') parts.push(`sublanguageid-${encodeURIComponent(lang)}`);

  const data = await fetchJsonWithTimeout(`${REST_OPENSUBTITLES_BASE}/${parts.join('/')}`, {
    'x-user-agent': 'VLSub 0.10.2',
  });
  return mapRestResults(data).slice(0, 30);
};

/**
 * Downloads a subtitle file into app cache so VLC can attach it via `subtitleUri`.
 */
export const downloadSubtitleToCache = async (subtitleItem) => {
  const url = normalizeSubtitleUrl(subtitleItem?.url);
  if (!url) {
    throw new Error('Subtitle download URL is invalid');
  }
  const ext = subtitleItem?.format === 'vtt' ? 'vtt' : 'srt';
  const cacheDir = FileSystem.cacheDirectory || '';
  const localPath = `${cacheDir}adm_sub_${Date.now()}_${Math.random().toString(36).slice(2, 7)}.${ext}`;
  const result = await FileSystem.downloadAsync(url, localPath);
  if (!result || !result.uri) {
    await FileSystem.deleteAsync(localPath, { idempotent: true }).catch(() => {});
    throw new Error('Subtitle download failed');
  }
  if (!(result.status >= 200 && result.status < 300)) {
    await FileSystem.deleteAsync(result.uri, { idempotent: true }).catch(() => {});
    throw new Error(`Subtitle download failed (HTTP ${result.status ?? 'unknown'})`);
  }
  const info = await FileSystem.getInfoAsync(result.uri).catch(() => null);
  if (!info?.exists || !info.size || info.size > MAX_SUBTITLE_BYTES) {
    await FileSystem.deleteAsync(result.uri, { idempotent: true }).catch(() => {});
    throw new Error(info?.size > MAX_SUBTITLE_BYTES ? 'Subtitle file is too large' : 'Downloaded subtitle was empty');
  }
  return {
    uri: result.uri,
    name: subtitleItem?.title || `subtitle.${ext}`,
  };
};
