import React, { useEffect, useState, useCallback, useRef } from 'react';
import {
  ActivityIndicator,
  Animated,
  Easing,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import AnimatedSheetModal from './AnimatedSheetModal';
import { Image } from 'expo-image';
import Ionicons from '@expo/vector-icons/Ionicons';
import {
  TMDB_BASE_URL,
  getTmdbApiKey,
  getTmdbApiKeyRevision,
  hydrateTmdbApiKey,
  isTmdbConfigured,
  isTmdbKeyHydrated,
  subscribeTmdbApiKey,
} from '../config/tmdb';

const MAX_CACHE = 40;
const creditsCache = new Map();
const personCache = new Map();

const setBoundedCache = (map, key, val) => {
  if (map.has(key)) map.delete(key);
  else if (map.size >= MAX_CACHE) {
    const oldest = map.keys().next().value;
    if (oldest) map.delete(oldest);
  }
  map.set(key, val);
};

const fetchJson = async (url, signal) => {
  if (typeof fetch !== 'function') return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  const onAbort = () => controller.abort();
  signal?.addEventListener?.('abort', onAbort);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res?.ok) return null;
    return await res.json();
  } catch (_) {
    return null;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener?.('abort', onAbort);
  }
};

const normalizeActor = (c) => ({
  id: c?.id || null,
  name: c?.name || '',
  character: c?.character || c?.roles?.[0]?.character || '',
  profileUrl: c?.profile_path ? `https://image.tmdb.org/t/p/w185${c.profile_path}` : null,
});

const getInitials = (name) => {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
};

const resolveTmdbCast = async ({ imdbId, tmdbId, mediaType, title, year }, signal) => {
  if (!isTmdbKeyHydrated()) await hydrateTmdbApiKey();
  const apiKey = getTmdbApiKey();
  if (!apiKey) return null;
  const isSeries = mediaType === 'series' || mediaType === 'tv';
  const primaryKind = isSeries ? 'tv' : 'movie';
  const cacheKey = `${primaryKind}:${tmdbId || imdbId || title}:${year || ''}`;
  if (creditsCache.has(cacheKey)) return creditsCache.get(cacheKey);

  let targetKind = primaryKind;
  let resolvedId = tmdbId ? String(tmdbId).replace(/^tmdb:/i, '').trim() : '';
  if (!/^\d+$/.test(resolvedId)) resolvedId = '';

  // 1. Resolve via IMDb ID
  const cleanImdb = imdbId ? String(imdbId).split(':')[0].trim() : '';
  if (!resolvedId && /^tt\d+$/i.test(cleanImdb)) {
    const found = await fetchJson(
      `${TMDB_BASE_URL}/find/${cleanImdb}?api_key=${encodeURIComponent(apiKey)}&external_source=imdb_id`,
      signal
    );
    if (found) {
      const tvHit = found.tv_results?.[0];
      const movieHit = found.movie_results?.[0];
      const pick = isSeries ? (tvHit || movieHit) : (movieHit || tvHit);
      if (pick?.id) {
        resolvedId = String(pick.id);
        targetKind = tvHit && pick === tvHit ? 'tv' : 'movie';
      }
    }
  }

  // 2. Fallback resolve via multi-search by title (+ year match preference)
  if (!resolvedId && title) {
    const searchData = await fetchJson(
      `${TMDB_BASE_URL}/search/multi?api_key=${encodeURIComponent(apiKey)}&query=${encodeURIComponent(title.trim())}`,
      signal
    );
    const candidates = (searchData?.results || []).filter(
      (r) => r && (r.media_type === 'movie' || r.media_type === 'tv')
    );
    const yearMatch = String(year || '').match(/\d{4}/)?.[0];
    const best =
      candidates.find((r) => {
        const d = r.release_date || r.first_air_date || '';
        return r.media_type === primaryKind && (!yearMatch || d.startsWith(yearMatch));
      }) ||
      candidates.find((r) => r.media_type === primaryKind) ||
      candidates[0];
    if (best?.id) {
      resolvedId = String(best.id);
      targetKind = best.media_type === 'tv' ? 'tv' : 'movie';
    }
  }

  if (!resolvedId) return null;

  const credits = await fetchJson(
    `${TMDB_BASE_URL}/${targetKind}/${resolvedId}/credits?api_key=${encodeURIComponent(apiKey)}`,
    signal
  );
  let castList = Array.isArray(credits?.cast) ? credits.cast : [];

  // Some multi-season TV entries expose top cast on aggregate_credits instead
  if (castList.length === 0 && targetKind === 'tv') {
    const agg = await fetchJson(
      `${TMDB_BASE_URL}/tv/${resolvedId}/aggregate_credits?api_key=${encodeURIComponent(apiKey)}`,
      signal
    );
    castList = Array.isArray(agg?.cast) ? agg.cast : [];
  }

  const normalized = castList
    .filter((c) => c?.name)
    .slice(0, 12)
    .map(normalizeActor);

  if (normalized.length > 0) {
    setBoundedCache(creditsCache, cacheKey, normalized);
  }
  return normalized;
};

const ActorAvatar = React.memo(({ actor, size = 72, theme }) => {
  const [failed, setFailed] = useState(false);

  if (!actor?.profileUrl || failed) {
    return (
      <View
        style={[
          styles.avatarFallback,
          {
            width: size,
            height: size,
            borderRadius: size / 2,
            backgroundColor: theme.colors.badgeBg || theme.colors.primaryLight,
            borderColor: theme.colors.badgeBorder || theme.colors.glassBorderGlow || theme.colors.primary,
          },
        ]}
      >
        <Text style={[styles.avatarInitials, { color: theme.colors.primary, fontSize: size * 0.28 }]}>
          {getInitials(actor?.name)}
        </Text>
      </View>
    );
  }

  return (
    <Image
      source={{ uri: actor.profileUrl }}
      recyclingKey={actor.profileUrl}
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        borderWidth: 1.5,
        borderColor: theme.colors.glassBorderGlow || theme.colors.glassBorder,
        backgroundColor: theme.colors.skeletonBase,
      }}
      contentFit="cover"
      contentPosition="top"
      cachePolicy="memory-disk"
      transition={180}
      onError={() => setFailed(true)}
    />
  );
});

const TopActorsSection = ({
  imdbId,
  tmdbId,
  mediaType,
  title,
  year,
  fallbackCast,
  theme,
  onSelectTitle,
}) => {
  const [actors, setActors] = useState([]);
  const [loading, setLoading] = useState(false);
  const [selectedActor, setSelectedActor] = useState(null);
  const [actorDetail, setActorDetail] = useState(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [tmdbRevision, setTmdbRevision] = useState(() => getTmdbApiKeyRevision());
  const actorReqSeqRef = useRef(0);
  const actorAbortRef = useRef(null);
  const castFadeAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    return () => {
      actorAbortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    return subscribeTmdbApiKey((rev) => {
      creditsCache.clear();
      personCache.clear();
      setTmdbRevision(rev);
    });
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    let cancelled = false;

    const load = async () => {
      if (!imdbId && !tmdbId && !title) {
        setActors([]);
        setLoading(false);
        return;
      }
      if (!isTmdbKeyHydrated()) await hydrateTmdbApiKey();
      if (cancelled || !isTmdbConfigured()) {
        setActors([]);
        setLoading(false);
        return;
      }
      setLoading(true);
      const resolved = await resolveTmdbCast(
        { imdbId, tmdbId, mediaType, title, year },
        controller.signal
      );
      if (!cancelled) {
        setActors(Array.isArray(resolved) ? resolved : []);
        setLoading(false);
      }
    };

    void load();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [imdbId, tmdbId, mediaType, title, year, tmdbRevision]);

  const handleCloseActor = useCallback(() => {
    actorReqSeqRef.current += 1;
    if (actorAbortRef.current) {
      actorAbortRef.current.abort();
      actorAbortRef.current = null;
    }
    setLoadingDetail(false);
    setSelectedActor(null);
  }, []);

  const handleOpenActor = useCallback(async (actor) => {
    if (!actor?.id) return;
    const seq = ++actorReqSeqRef.current;
    if (actorAbortRef.current) {
      actorAbortRef.current.abort();
      actorAbortRef.current = null;
    }

    if (!isTmdbKeyHydrated()) await hydrateTmdbApiKey();
    if (seq !== actorReqSeqRef.current) return;
    const apiKey = getTmdbApiKey();
    if (!apiKey) return;

    setSelectedActor(actor);
    if (personCache.has(actor.id)) {
      setLoadingDetail(false);
      setActorDetail(personCache.get(actor.id));
      return;
    }

    const controller = new AbortController();
    actorAbortRef.current = controller;
    setActorDetail(null);
    setLoadingDetail(true);
    try {
      const data = await fetchJson(
        `${TMDB_BASE_URL}/person/${actor.id}?api_key=${encodeURIComponent(apiKey)}&append_to_response=combined_credits`,
        controller.signal
      );
      if (seq !== actorReqSeqRef.current || controller.signal.aborted) return;
      if (data) {
        const seen = new Set();
        const topTitles = (data.combined_credits?.cast || [])
          .filter((c) => {
            if (!c?.id || !c?.poster_path) return false;
            if (c.media_type !== 'movie' && c.media_type !== 'tv') return false;
            const k = `${c.media_type}:${c.id}`;
            if (seen.has(k)) return false;
            seen.add(k);
            return true;
          })
          .sort((a, b) => (b.popularity || 0) - (a.popularity || 0))
          .slice(0, 10)
          .map((c) => ({
            id: `tmdb:${c.id}`,
            tmdbId: c.id,
            name: c.title || c.name,
            title: c.title || c.name,
            type: c.media_type === 'tv' ? 'series' : 'movie',
            poster: `https://image.tmdb.org/t/p/w342${c.poster_path}`,
            background: c.backdrop_path ? `https://image.tmdb.org/t/p/w780${c.backdrop_path}` : '',
            year: (c.release_date || c.first_air_date || '').slice(0, 4),
            imdbRating: c.vote_average ? c.vote_average.toFixed(1) : undefined,
          }));

        const parsed = {
          biography: data.biography || '',
          birthday: data.birthday || '',
          place_of_birth: data.place_of_birth || '',
          known_for_department: data.known_for_department || 'Acting',
          profileLarge: data.profile_path
            ? `https://image.tmdb.org/t/p/w342${data.profile_path}`
            : actor.profileUrl,
          titles: topTitles,
        };
        setBoundedCache(personCache, actor.id, parsed);
        setActorDetail(parsed);
      }
    } finally {
      if (seq === actorReqSeqRef.current) {
        setLoadingDetail(false);
      }
    }
  }, []);

  // Build fallback list from Cinemeta cast names if TMDB hasn't responded yet or missed
  const fallbackList = React.useMemo(() => {
    const raw = Array.isArray(fallbackCast)
      ? fallbackCast
      : typeof fallbackCast === 'string' && fallbackCast.trim()
        ? fallbackCast.split(',').map((s) => s.trim())
        : [];
    return raw
      .slice(0, 8)
      .map((p) => (typeof p === 'string' ? { id: null, name: p, character: '', profileUrl: null } : normalizeActor(p)))
      .filter((p) => p.name);
  }, [fallbackCast]);

  const displayActors = actors.length > 0 ? actors : fallbackList;

  useEffect(() => {
    if (displayActors.length === 0) return;
    castFadeAnim.setValue(0);
    Animated.timing(castFadeAnim, {
      toValue: 1,
      duration: 240,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [displayActors.length, castFadeAnim]);

  if (!loading && displayActors.length === 0) return null;

  return (
    <Animated.View
      style={[
        styles.container,
        displayActors.length > 0 && {
          opacity: castFadeAnim.interpolate({ inputRange: [0, 1], outputRange: [0.85, 1] }),
          transform: [{ translateY: castFadeAnim.interpolate({ inputRange: [0, 1], outputRange: [8, 0] }) }],
        },
      ]}
    >
      <View style={styles.headerRow}>
        <Text style={[styles.sectionTitle, { color: theme.colors.textSecondary }]}>Top Actors</Text>
        {loading && <ActivityIndicator size="small" color={theme.colors.primary} />}
      </View>

      <View style={styles.actorsGrid}>
        {displayActors.map((actor, idx) => {
          const isTappable = Boolean(actor.id);
          return (
            <TouchableOpacity
              key={`${actor.id || actor.name}-${idx}`}
              style={styles.actorItem}
              activeOpacity={isTappable ? 0.75 : 1}
              onPress={() => isTappable && handleOpenActor(actor)}
            >
              <ActorAvatar actor={actor} size={62} theme={theme} />
              <Text style={[styles.actorName, { color: theme.colors.text }]} numberOfLines={2}>
                {actor.name}
              </Text>
              {!!actor.character && (
                <Text style={[styles.actorRole, { color: theme.colors.textSecondary }]} numberOfLines={2}>
                  {actor.character}
                </Text>
              )}
            </TouchableOpacity>
          );
        })}
      </View>

      {/* Actor Bio & Filmography Modal */}
      <AnimatedSheetModal
        visible={Boolean(selectedActor)}
        variant="dialog"
        backdropColor={theme.colors.modalOverlay || 'rgba(0,0,0,0.72)'}
        overlayStyle={{ padding: 20 }}
        onRequestClose={handleCloseActor}
      >
          <View
            style={[
              styles.modalCard,
              {
                backgroundColor: theme.colors.glassBackgroundStrong || theme.colors.surfaceElevated || theme.colors.surface,
                borderColor: theme.colors.glassBorder || theme.colors.border,
              },
              theme.shadows?.elevated,
            ]}
          >
            <View style={styles.modalHeader}>
              <View style={styles.modalProfileRow}>
                <ActorAvatar
                  actor={{
                    ...selectedActor,
                    profileUrl: actorDetail?.profileLarge || selectedActor?.profileUrl,
                  }}
                  size={68}
                  theme={theme}
                />
                <View style={{ flex: 1 }}>
                  <Text style={[styles.modalActorName, { color: theme.colors.text }]} numberOfLines={2}>
                    {selectedActor?.name}
                  </Text>
                  {!!selectedActor?.character && (
                    <Text style={[styles.modalActorRole, { color: theme.colors.primary }]} numberOfLines={1}>
                      as {selectedActor.character}
                    </Text>
                  )}
                  {!!(actorDetail?.place_of_birth || actorDetail?.birthday) && (
                    <Text style={[styles.modalMeta, { color: theme.colors.textSecondary }]} numberOfLines={1}>
                      {[actorDetail.birthday, actorDetail.place_of_birth].filter(Boolean).join(' • ')}
                    </Text>
                  )}
                </View>
              </View>
              <TouchableOpacity
                onPress={handleCloseActor}
                style={[styles.closeBtn, { backgroundColor: theme.colors.surfaceTinted || theme.colors.cardBackground, borderColor: theme.colors.cardBorder || theme.colors.border, borderWidth: 1 }]}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              >
                <Ionicons name="close" size={18} color={theme.colors.text} />
              </TouchableOpacity>
            </View>

            {loadingDetail ? (
              <View style={{ paddingVertical: 28, alignItems: 'center' }}>
                <ActivityIndicator size="small" color={theme.colors.primary} />
              </View>
            ) : (
              <ScrollView showsVerticalScrollIndicator={false} style={{ maxHeight: 340 }}>
                {!!actorDetail?.biography && (
                  <Text style={[styles.modalBio, { color: theme.colors.textSecondary }]} numberOfLines={5}>
                    {actorDetail.biography}
                  </Text>
                )}

                {actorDetail?.titles?.length > 0 && (
                  <View style={styles.knownForWrap}>
                    <Text style={[styles.knownForTitle, { color: theme.colors.text }]}>
                      Movies & Series
                    </Text>
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10 }}>
                      {actorDetail.titles.map((t) => (
                        <TouchableOpacity
                          key={t.id}
                          style={styles.creditPosterCard}
                          activeOpacity={0.8}
                          onPress={() => {
                            setSelectedActor(null);
                            onSelectTitle?.(t, t.type);
                          }}
                        >
                          <Image
                            source={{ uri: t.poster }}
                            style={[styles.creditPosterImg, { backgroundColor: theme.colors.skeletonBase }]}
                            contentFit="cover"
                            cachePolicy="memory-disk"
                          />
                          <Text style={[styles.creditPosterTitle, { color: theme.colors.text }]} numberOfLines={2}>
                            {t.name}
                          </Text>
                          {!!t.year && (
                            <Text style={[styles.creditPosterYear, { color: theme.colors.textSecondary }]}>
                              {t.year}
                            </Text>
                          )}
                        </TouchableOpacity>
                      ))}
                    </ScrollView>
                  </View>
                )}
              </ScrollView>
            )}
          </View>
      </AnimatedSheetModal>
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  container: {
    marginTop: 4,
    marginBottom: 8,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  sectionTitle: {
    fontSize: 12,
    fontWeight: '600',
    letterSpacing: 0.1,
  },
  actorsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'flex-start',
    rowGap: 14,
  },
  actorItem: {
    width: '25%',
    alignItems: 'center',
    paddingHorizontal: 3,
    paddingVertical: 2,
  },
  avatarFallback: {
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarInitials: {
    fontWeight: '800',
  },
  actorName: {
    width: '100%',
    marginTop: 7,
    fontSize: 11.5,
    fontWeight: '700',
    textAlign: 'center',
    lineHeight: 14,
  },
  actorRole: {
    width: '100%',
    marginTop: 2,
    fontSize: 10,
    fontWeight: '500',
    textAlign: 'center',
    lineHeight: 13,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.72)',
    justifyContent: 'center',
    paddingHorizontal: 18,
  },
  modalCard: {
    borderRadius: 22,
    borderCurve: 'continuous',
    borderWidth: 1,
    padding: 16,
    maxHeight: '80%',
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 10,
    marginBottom: 12,
  },
  modalProfileRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  modalActorName: {
    fontSize: 18,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  modalActorRole: {
    fontSize: 12.5,
    fontWeight: '600',
    marginTop: 2,
  },
  modalMeta: {
    fontSize: 11,
    marginTop: 2,
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalBio: {
    fontSize: 12.5,
    lineHeight: 18,
    marginBottom: 14,
  },
  knownForWrap: {
    gap: 8,
  },
  knownForTitle: {
    fontSize: 13,
    fontWeight: '700',
  },
  creditPosterCard: {
    width: 92,
  },
  creditPosterImg: {
    width: 92,
    height: 134,
    borderRadius: 12,
  },
  creditPosterTitle: {
    fontSize: 11.5,
    fontWeight: '600',
    marginTop: 5,
    lineHeight: 14,
  },
  creditPosterYear: {
    fontSize: 10,
    marginTop: 1,
  },
});

export default React.memo(TopActorsSection);
