/**
 * Utility to detect and format release status for movies and TV series.
 * Identifies unreleased / upcoming content where providers might have
 * metadata but the actual theatrical / streaming release has not occurred.
 */

export const isMediaUnreleased = (media) => {
  if (!media || typeof media !== 'object') return false;

  // 1. Explicit TMDB status check
  const status = String(media.status || '').toLowerCase().trim();
  if (['in production', 'post production', 'planned', 'rumored', 'upcoming'].includes(status)) {
    return true;
  }

  // 2. Exact release date check (supports release_date, first_air_date, released)
  const dateStr = media.release_date || media.first_air_date || media.released;
  if (dateStr && typeof dateStr === 'string') {
    const trimmed = dateStr.trim();
    // Only check if it's a full date YYYY-MM-DD or parseable ISO date
    if (trimmed.length >= 8) {
      const parsed = new Date(trimmed);
      if (!isNaN(parsed.getTime())) {
        const now = new Date();
        // Give 24 hour grace period for timezone variance
        if (parsed.getTime() > now.getTime() + 86400000) {
          return true;
        }
      }
    }
  }

  // 3. Year check
  const rawYear = media.year || media.releaseInfo || '';
  const yearMatch = String(rawYear).match(/\b(20\d{2})\b/);
  if (yearMatch) {
    const yearNum = parseInt(yearMatch[1], 10);
    const currentYear = new Date().getFullYear();
    if (yearNum > currentYear) {
      return true;
    }
  }

  // 4. Series check: if all available episodes have future release dates
  if (media.type === 'series' && Array.isArray(media.videos) && media.videos.length > 0) {
    const hasAnyAired = media.videos.some(v => {
      if (!v?.released) return false;
      const d = new Date(v.released);
      return !isNaN(d.getTime()) && d.getTime() <= Date.now();
    });
    const hasFuture = media.videos.some(v => {
      if (!v?.released) return false;
      const d = new Date(v.released);
      return !isNaN(d.getTime()) && d.getTime() > Date.now();
    });
    if (!hasAnyAired && hasFuture) {
      return true;
    }
  }

  return false;
};

export const getReleaseStatusInfo = (media) => {
  const unreleased = isMediaUnreleased(media);
  if (!unreleased || !media) {
    return {
      isUnreleased: false,
      label: '',
      formattedDate: '',
    };
  }

  const dateStr = media.release_date || media.first_air_date || media.released;
  let formattedDate = '';
  if (dateStr && typeof dateStr === 'string' && dateStr.length >= 8) {
    const parsed = new Date(dateStr);
    if (!isNaN(parsed.getTime())) {
      formattedDate = parsed.toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      });
    }
  }

  const rawYear = media.year || media.releaseInfo || '';
  const yearMatch = String(rawYear).match(/\b(20\d{2})\b/);
  const displayYear = yearMatch ? yearMatch[1] : '';

  const label = formattedDate ? `Releases ${formattedDate}` : (displayYear ? `Coming in ${displayYear}` : 'Coming Soon');

  return {
    isUnreleased: true,
    label,
    formattedDate,
    displayYear,
  };
};
