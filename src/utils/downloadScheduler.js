/**
 * Download Scheduler helpers.
 * Supports restricting automatic/queued downloads to an allowed time window
 * (e.g. overnight 11 PM - 7 AM) in addition to the existing Wi-Fi Only gate.
 */

export const SCHEDULE_PRESETS = [
  { id: 'off', label: 'Anytime', enabled: false, startHour: 23, endHour: 7 },
  { id: 'night', label: 'Night (11 PM – 7 AM)', enabled: true, startHour: 23, endHour: 7 },
  { id: 'late', label: 'Late Night (1 AM – 6 AM)', enabled: true, startHour: 1, endHour: 6 },
  { id: 'offpeak', label: 'Off-Peak (12 AM – 8 AM)', enabled: true, startHour: 0, endHour: 8 },
];

export const normalizeHour = (h, fallback = 0) => {
  const n = Math.floor(Number(h));
  if (!Number.isFinite(n)) return fallback;
  return ((n % 24) + 24) % 24;
};

/**
 * Returns true if downloads are permitted right now under `settings`.
 */
export const isWithinDownloadWindow = (settings, nowDate = new Date()) => {
  if (!settings || !settings.downloadScheduleEnabled) return true;
  const start = normalizeHour(settings.downloadScheduleStart, 23);
  const end = normalizeHour(settings.downloadScheduleEnd, 7);
  if (start === end) return true;
  const hour = nowDate.getHours();
  if (start < end) {
    return hour >= start && hour < end;
  }
  // Overnight wraparound (e.g. 23 -> 7)
  return hour >= start || hour < end;
};

export const formatHourLabel = (hour) => {
  const h = normalizeHour(hour, 0);
  const period = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12} ${period}`;
};

export const formatScheduleWindow = (settings) => {
  if (!settings || !settings.downloadScheduleEnabled) return 'Anytime (Scheduler off)';
  const start = normalizeHour(settings.downloadScheduleStart, 23);
  const end = normalizeHour(settings.downloadScheduleEnd, 7);
  return `${formatHourLabel(start)} – ${formatHourLabel(end)}`;
};
