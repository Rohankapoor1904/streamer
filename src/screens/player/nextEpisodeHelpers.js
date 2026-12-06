/**
 * Vega-parity pure Next Episode, chronological ordering, Auto-Next, and prefetch helpers.
 * Free of React/storage dependencies so both PlayerScreen and unit tests can import directly.
 */

export const AUTO_NEXT_COUNTDOWN_SECONDS = 10;
export const AUTO_NEXT_SEEK_BACK_SECONDS = 3;
export const NEXT_EPISODE_PREFETCH_SECONDS = 180;
export const WATCHED_FRACTION = 0.85;

const MULTI_EPISODE_PATTERN =
  /(?:episode|ep|e)\s{0,2}\d{1,4}\s{0,2}(?:[-–,&/]|\band\b)\s{0,2}(?:episode|ep|e)?\s{0,2}\d{1,4}/i;
const FRACTIONAL_EPISODE_PATTERN =
  /(?:e|episode\s*|ep\s*|^\s*)\d+\.\d{1,2}(?!\d)(?:\D|$)/i;
const EXPLICIT_SEASON_EPISODE_PATTERN =
  /(?:^|[^a-z0-9])s(\d{1,3})[ ._-]*e(\d{1,4})(?!\d)/i;
const CROSS_SEASON_EPISODE_PATTERN =
  /(?:^|[^a-z0-9])(\d{1,3})x(\d{1,4})(?!\d)/i;
const TITLE_SEASON_PATTERN =
  /(?:^|[^a-z0-9])(?:season[ ._-]*|s)(\d{1,3})(?!\d)/i;
const FOLDER_SEASON_PATTERN =
  /(?:^|[/ ._-])(?:season[ ._-]*|s)(\d{1,3})(?!\d)/i;
const EXPLICIT_EPISODE_PATTERN =
  /(?:^|[^a-z0-9])(?:episode|ep|e)[ .:_#-]*(\d{1,4})(?!\d)/i;
const PART_EPISODE_PATTERN =
  /(?:^|[^a-z0-9])(?:part|pt|chapter)[ .:_#-]*(\d{1,4})(?!\d)/i;
const PUNCTUATED_LEADING_NUMBER_PATTERN =
  /^\s*(\d{1,4})(?:\s*$|\s*[.:_-](?!\d))/;
const SPACE_LEADING_NUMBER_PATTERN = /^\s*(\d{1,4})\s+\S/;

export function parseEpisodeOrderKey(title = '', seasonTitle = '') {
  if (!title || typeof title !== 'string' || !title.trim()) {
    return undefined;
  }
  if (
    MULTI_EPISODE_PATTERN.test(title) ||
    FRACTIONAL_EPISODE_PATTERN.test(title)
  ) {
    return undefined;
  }

  const seasonEpisodeMatch =
    title.match(EXPLICIT_SEASON_EPISODE_PATTERN) ||
    title.match(CROSS_SEASON_EPISODE_PATTERN);
  if (seasonEpisodeMatch) {
    const season = Number(seasonEpisodeMatch[1]);
    const episode = Number(seasonEpisodeMatch[2]);
    if (Number.isInteger(episode) && episode >= 0) {
      return { season, episode, explicit: true };
    }
  }

  const seasonMatch =
    title.match(TITLE_SEASON_PATTERN) ||
    String(seasonTitle || '').match(FOLDER_SEASON_PATTERN);
  const season = seasonMatch ? Number(seasonMatch[1]) : undefined;

  const explicitEpisodeMatch =
    title.match(EXPLICIT_EPISODE_PATTERN) || title.match(PART_EPISODE_PATTERN);
  if (explicitEpisodeMatch) {
    const episode = Number(explicitEpisodeMatch[1]);
    if (Number.isInteger(episode) && episode >= 0) {
      return { season, episode, explicit: true };
    }
  }

  const punctuatedMatch = title.match(PUNCTUATED_LEADING_NUMBER_PATTERN);
  if (punctuatedMatch) {
    const episode = Number(punctuatedMatch[1]);
    if (Number.isInteger(episode) && episode >= 0) {
      return { season, episode, explicit: true };
    }
  }

  const spaceMatch = title.match(SPACE_LEADING_NUMBER_PATTERN);
  if (spaceMatch) {
    const episode = Number(spaceMatch[1]);
    if (Number.isInteger(episode) && episode >= 0) {
      return { season, episode, explicit: false };
    }
  }

  return undefined;
}

function compareEpisodeOrderKeys(a, b) {
  if (a.season !== undefined && b.season !== undefined && a.season !== b.season) {
    return a.season - b.season;
  }
  return a.episode - b.episode;
}

/**
 * Returns true when numbered titles in [episodes] run from higher to lower,
 * as on providers that list newest episodes first.
 */
export function isDescendingEpisodeOrder(episodes, seasonTitle = '') {
  if (!Array.isArray(episodes) || episodes.length < 2) {
    return false;
  }

  const allKeys = [];
  const explicitKeys = [];
  for (const episode of episodes) {
    const label = episode?.title || episode?.name || '';
    const key = parseEpisodeOrderKey(label, seasonTitle);
    if (!key) {
      continue;
    }
    allKeys.push(key);
    if (key.explicit) {
      explicitKeys.push(key);
    }
  }

  let keys;
  if (explicitKeys.length >= 2 && explicitKeys.length * 2 >= episodes.length) {
    keys = explicitKeys;
  } else if (
    allKeys.length === episodes.length &&
    allKeys.length >= 2 &&
    (allKeys.length > 2 || compareEpisodeOrderKeys(allKeys[0], allKeys[1]) === 1)
  ) {
    keys = allKeys;
  } else {
    return false;
  }

  let descending = 0;
  let ascending = 0;
  for (let i = 1; i < keys.length; i++) {
    const diff = compareEpisodeOrderKeys(keys[i - 1], keys[i]);
    if (diff > 0) descending++;
    else if (diff < 0) ascending++;
  }

  return descending > 0 && descending >= ascending * 2;
}

/**
 * Returns [episodes] in chronological (earliest-first) order without mutating input.
 */
export function toChronologicalEpisodes(episodes, seasonTitle = '') {
  if (!Array.isArray(episodes)) return [];
  return isDescendingEpisodeOrder(episodes, seasonTitle)
    ? [...episodes].reverse()
    : episodes;
}

const hasFiniteNumber = (val) => val !== undefined && val !== null && val !== '' && Number.isFinite(Number(val));

/**
 * Normalizes and sorts ADM episode objects (`videos` / provider `episodeList`) chronologically.
 * - Handles providers returning descending (newest-first) order without colliding missing season/episode on (1, 1).
 * - Filters negative/invalid season numbers while preserving Season 0 specials cleanly.
 */
export function normalizeAndSortEpisodes(rawEpisodes, seasonTitle = '') {
  if (!Array.isArray(rawEpisodes) || rawEpisodes.length === 0) return [];
  const filtered = rawEpisodes.filter(v => v && (v.season !== undefined && v.season !== null ? Number(v.season) >= 0 : true));
  if (filtered.length === 0) return [];

  const allHaveExplicitNums = filtered.every(
    v => hasFiniteNumber(v.season) && (hasFiniteNumber(v.episodeNumber) || hasFiniteNumber(v.episode)),
  );

  const ordered = allHaveExplicitNums ? filtered : toChronologicalEpisodes(filtered, seasonTitle);
  let knownOrderCount = 0;
  const normalized = ordered.map((ep, idx) => {
    const hasExplicitSeason = hasFiniteNumber(ep.season);
    const hasExplicitEpisode = hasFiniteNumber(ep.episodeNumber) || hasFiniteNumber(ep.episode);
    const parsed = (!hasExplicitSeason || !hasExplicitEpisode)
      ? parseEpisodeOrderKey(ep?.title || ep?.name || '', seasonTitle)
      : null;
    if (hasExplicitEpisode || parsed?.episode !== undefined) {
      knownOrderCount += 1;
    }
    const season = hasExplicitSeason
      ? Number(ep.season)
      : (parsed?.season !== undefined ? parsed.season : 1);
    const episodeNum = hasFiniteNumber(ep.episodeNumber)
      ? Number(ep.episodeNumber)
      : (hasFiniteNumber(ep.episode)
        ? Number(ep.episode)
        : (parsed?.episode !== undefined ? parsed.episode : (idx + 1)));

    const entry = (ep.season === season && ep.episode === episodeNum && ep.episodeNumber === episodeNum)
      ? ep
      : {
        ...ep,
        season,
        episode: episodeNum,
        episodeNumber: episodeNum,
      };
    return { entry, season, episodeNum, idx };
  });

  if (allHaveExplicitNums || knownOrderCount >= 2) {
    normalized.sort((a, b) => {
      if (a.season !== b.season) return a.season - b.season;
      if (a.episodeNum !== b.episodeNum) return a.episodeNum - b.episodeNum;
      return a.idx - b.idx;
    });
  }

  return normalized.map((item) => item.entry);
}

export function getEpisodeIdentity(ep) {
  if (!ep || typeof ep !== 'object') return '';
  if (ep.id !== undefined && ep.id !== null && String(ep.id).trim() !== '') {
    return String(ep.id).trim();
  }
  if (typeof ep.link === 'string' && ep.link.trim() !== '') {
    return ep.link.trim();
  }
  if (typeof ep.sourceLink === 'string' && ep.sourceLink.trim() !== '') {
    return ep.sourceLink.trim();
  }
  if (hasFiniteNumber(ep.season) && (hasFiniteNumber(ep.episodeNumber) || hasFiniteNumber(ep.episode))) {
    return `${Number(ep.season)}:${Number(ep.episodeNumber ?? ep.episode)}`;
  }
  return '';
}

export function findCurrentEpisodeIndex(episodes, currentSeason, currentEpisode, activeEpisode = null) {
  if (!Array.isArray(episodes) || episodes.length === 0) return -1;
  const activeIdentity = getEpisodeIdentity(activeEpisode);
  if (activeEpisode || activeIdentity) {
    const directIdx = episodes.findIndex(ep =>
      ep === activeEpisode ||
      (activeIdentity !== '' && getEpisodeIdentity(ep) === activeIdentity),
    );
    if (directIdx !== -1) return directIdx;
  }

  const targetS = hasFiniteNumber(currentSeason) ? Number(currentSeason) : 1;
  const targetE = hasFiniteNumber(currentEpisode) ? Number(currentEpisode) : 1;
  return episodes.findIndex(v => {
    const s = hasFiniteNumber(v?.season) ? Number(v.season) : 1;
    const e = hasFiniteNumber(v?.episodeNumber ?? v?.episode) ? Number(v.episodeNumber ?? v.episode) : 1;
    return s === targetS && e === targetE;
  });
}

/**
 * Vega parity: strictly resolves the next listed episode and NEVER fabricates
 * an `episode + 1` past the end of a season or series finale.
 */
export function getNextEpisodeItem(episodes, currentSeason, currentEpisode, activeEpisode = null) {
  const idx = findCurrentEpisodeIndex(episodes, currentSeason, currentEpisode, activeEpisode);
  if (idx >= 0 && idx < episodes.length - 1) {
    return episodes[idx + 1];
  }
  return null;
}

export function shouldAutoPlayNext({ enabled, hasNext, isCasting = false, isMovie = false }) {
  return Boolean(enabled && hasNext && !isCasting && !isMovie);
}

export function isSeekAwayFromEnd(seekTime, duration) {
  if (!Number.isFinite(seekTime) || !Number.isFinite(duration) || duration <= 0) {
    return false;
  }
  return duration - seekTime >= AUTO_NEXT_SEEK_BACK_SECONDS;
}

export function shouldShowManualNextButton({ hasNextEpisode, hasProgress, position, duration }) {
  return Boolean(
    hasNextEpisode &&
    hasProgress &&
    Number.isFinite(duration) &&
    duration > 0 &&
    Number.isFinite(position) &&
    position / duration > 0.8,
  );
}

export function isEpisodeWatched(position = 0, duration = 0) {
  return (
    Number.isFinite(position) &&
    Number.isFinite(duration) &&
    duration > 0 &&
    position / duration > WATCHED_FRACTION
  );
}

export function getResumePosition(position = 0, duration = 0) {
  if (!Number.isFinite(position) || position <= 5) return 0;
  if (isEpisodeWatched(position, duration)) return 0;
  return position;
}

export function shouldPrefetchNextEpisode({
  currentTime,
  duration,
  nextEpisode,
  isSeries,
  isLocalFile = false,
  isExternalVideo = false,
}) {
  if (!nextEpisode || !isSeries || isLocalFile || isExternalVideo) return false;
  if (!Number.isFinite(currentTime) || !Number.isFinite(duration) || duration <= 0 || currentTime <= 0) {
    return false;
  }
  return duration - currentTime <= NEXT_EPISODE_PREFETCH_SECONDS || currentTime / duration >= WATCHED_FRACTION;
}

/**
 * Normalizes episode switch input coming from either the end-of-episode
 * Next Episode button or the in-player Episodes List drawer so both paths pass
 * clean, consistent coordinates, provider identity, quality, and infoHash.
 */
export function normalizeEpisodeTransitionInput({
  targetSeason,
  targetEpisode,
  targetTitle,
  isAutoNext = false,
  episodeObj = null,
  routeParams = null,
  activeStream = null,
  meta = null,
  seriesId = null,
  selectedQuality = null,
  activeUrl = '',
} = {}) {
  const rawSeason = episodeObj?.season ?? targetSeason ?? 1;
  const rawEpisode = episodeObj?.episodeNumber ?? episodeObj?.episode ?? targetEpisode ?? 1;
  const seasonNum = Number(rawSeason);
  const episodeNum = Number(rawEpisode);
  const season = Number.isFinite(seasonNum) && seasonNum >= 0 ? seasonNum : 1;
  const episode = Number.isFinite(episodeNum) && episodeNum >= 0 ? episodeNum : 1;
  const title = episodeObj?.title || episodeObj?.name || targetTitle || `Episode ${episode}`;

  const epAddonId = episodeObj?.addonId ? String(episodeObj.addonId) : '';
  const activeAddonId = activeStream?.addonId ? String(activeStream.addonId) : '';
  const rawAddonId =
    (epAddonId && !epAddonId.startsWith('provider.') ? epAddonId : null) ||
    (activeAddonId && !activeAddonId.startsWith('provider.') ? activeAddonId : null) ||
    (activeAddonId.startsWith('provider.') ? null : (routeParams?.targetAddonId || routeParams?.addonId || null));
  const cleanAddonId = rawAddonId && !String(rawAddonId).startsWith('provider.') ? String(rawAddonId) : null;

  const rawProvider =
    episodeObj?.targetProvider ||
    episodeObj?.provider ||
    routeParams?.targetProvider ||
    (rawAddonId && String(rawAddonId).startsWith('provider.') ? String(rawAddonId).replace(/^provider\./, '') : null) ||
    activeStream?.providerValue ||
    null;
  const provider = rawProvider && !String(rawProvider).startsWith('addon.')
    ? String(rawProvider).replace(/^provider\./, '')
    : null;

  const quality =
    episodeObj?.quality ||
    activeStream?.quality ||
    routeParams?.quality ||
    (selectedQuality && selectedQuality !== 'Auto' ? selectedQuality : null) ||
    null;

  let infoHash = activeStream?.infoHash || routeParams?.selectedStream?.infoHash || '';
  if (!infoHash && activeUrl) {
    const match = String(activeUrl).match(/[?&](?:infoHash|infohash|hash)=([a-zA-Z0-9]{32,40})/i);
    if (match) infoHash = match[1].toLowerCase();
  }

  return {
    season,
    episode,
    episodeKey: `${season}:${episode}`,
    title,
    isAutoNext: Boolean(isAutoNext),
    imdbId: meta?.imdb_id || meta?.imdbId || (seriesId && String(seriesId).startsWith('tt') ? seriesId : null) || null,
    seriesId: seriesId || meta?.id || null,
    provider,
    addonId: cleanAddonId,
    addonName: episodeObj?.addonName || routeParams?.targetAddonName || routeParams?.addonName || activeStream?.addonName || null,
    quality,
    server: activeStream?.server || routeParams?.server || null,
    infoHash: infoHash ? infoHash.toLowerCase() : null,
    postLink: episodeObj?.postLink || routeParams?.targetPostLink || null,
    postTitle: episodeObj?.postTitle || routeParams?.targetPostTitle || null,
    episodeLink: episodeObj?.link || episodeObj?.sourceLink || null,
  };
}
