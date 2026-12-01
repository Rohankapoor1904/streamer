// ─────────────────────────────────────────────────────────────────────────────
// ADM Design System (v8 — Calibrated Cinematic Palettes)
//
// Colour rules (Material dark-theme guidance + OLED readability research):
//  • Saturated accents "vibrate" on dark surfaces and fail contrast, so every
//    accent has a per-mode TONE: a softened, slightly lighter tone for Dark /
//    AMOLED and a deeper tone for Light (enough contrast on white).
//  • Pure white text on pure black causes halation (text glow/bleed), so the
//    AMOLED theme keeps #000 backgrounds (power + true black) but uses
//    off-white text and gently lifted neutral surfaces for depth.
//  • Accent fills, glows and borders use low alpha so buttons and chips read
//    as premium instead of loud.
// The base `primary` of each palette stays the brand swatch shown in Settings.
// ─────────────────────────────────────────────────────────────────────────────

export const ACCENT_PALETTES = {
  violet: {
    id: 'violet',
    tones: { dark: '#9568FF', light: '#6D4FD8' },
    name: 'Electric Violet',
    primary: '#8B5CF6',
    primaryDark: '#6D28D9',
    primaryGradient: ['#A78BFA', '#8B5CF6', '#6D28D9'],
    primaryLight: 'rgba(139, 92, 246, 0.22)',
    accentGlow: 'rgba(139, 92, 246, 0.42)',
    glassBorderGlow: 'rgba(139, 92, 246, 0.56)',
    badgeBg: 'rgba(139, 92, 246, 0.22)',
    badgeBorder: 'rgba(139, 92, 246, 0.54)',
  },
  crimson: {
    id: 'crimson',
    tones: { dark: '#F23842', light: '#C8102E' },
    name: 'Film Red',
    primary: '#E50914',
    primaryDark: '#B80710',
    primaryGradient: ['#FF2E3B', '#E50914', '#990000'],
    primaryLight: 'rgba(229, 9, 20, 0.22)',
    accentGlow: 'rgba(229, 9, 20, 0.42)',
    glassBorderGlow: 'rgba(229, 9, 20, 0.54)',
    badgeBg: 'rgba(229, 9, 20, 0.22)',
    badgeBorder: 'rgba(229, 9, 20, 0.54)',
  },
  cyan: {
    id: 'cyan',
    tones: { dark: '#12D3EC', light: '#0A8396' },
    name: 'Hyper Cyan',
    primary: '#06B6D4',
    primaryDark: '#0E7490',
    primaryGradient: ['#22D3EE', '#06B6D4', '#0891B2'],
    primaryLight: 'rgba(6, 182, 212, 0.22)',
    accentGlow: 'rgba(6, 182, 212, 0.42)',
    glassBorderGlow: 'rgba(6, 182, 212, 0.54)',
    badgeBg: 'rgba(6, 182, 212, 0.22)',
    badgeBorder: 'rgba(6, 182, 212, 0.54)',
  },
  sapphire: {
    id: 'sapphire',
    tones: { dark: '#4B8EFF', light: '#2463EB' },
    name: 'Electric Sapphire',
    primary: '#3B82F6',
    primaryDark: '#1D4ED8',
    primaryGradient: ['#60A5FA', '#3B82F6', '#1E40AF'],
    primaryLight: 'rgba(59, 130, 246, 0.22)',
    accentGlow: 'rgba(59, 130, 246, 0.42)',
    glassBorderGlow: 'rgba(59, 130, 246, 0.54)',
    badgeBg: 'rgba(59, 130, 246, 0.22)',
    badgeBorder: 'rgba(59, 130, 246, 0.54)',
  },
  emerald: {
    id: 'emerald',
    tones: { dark: '#1AD395', light: '#0B8F63' },
    name: 'Emerald Mint',
    primary: '#10B981',
    primaryDark: '#047857',
    primaryGradient: ['#34D399', '#10B981', '#059669'],
    primaryLight: 'rgba(16, 185, 129, 0.22)',
    accentGlow: 'rgba(16, 185, 129, 0.40)',
    glassBorderGlow: 'rgba(16, 185, 129, 0.54)',
    badgeBg: 'rgba(16, 185, 129, 0.22)',
    badgeBorder: 'rgba(16, 185, 129, 0.54)',
  },
  amber: {
    id: 'amber',
    tones: { dark: '#FBB224', light: '#B86E00' },
    name: 'Cinema Amber',
    primary: '#F59E0B',
    primaryDark: '#B45309',
    primaryGradient: ['#FBBF24', '#F59E0B', '#D97706'],
    primaryLight: 'rgba(245, 158, 11, 0.22)',
    accentGlow: 'rgba(245, 158, 11, 0.40)',
    glassBorderGlow: 'rgba(245, 158, 11, 0.54)',
    badgeBg: 'rgba(245, 158, 11, 0.22)',
    badgeBorder: 'rgba(245, 158, 11, 0.54)',
  },
  coral: {
    id: 'coral',
    tones: { dark: '#FF5777', light: '#D92D57' },
    name: 'Neon Coral',
    primary: '#FF4D6D',
    primaryDark: '#C9184A',
    primaryGradient: ['#FF758F', '#FF4D6D', '#C9184A'],
    primaryLight: 'rgba(255, 77, 109, 0.22)',
    accentGlow: 'rgba(255, 77, 109, 0.42)',
    glassBorderGlow: 'rgba(255, 77, 109, 0.54)',
    badgeBg: 'rgba(255, 77, 109, 0.22)',
    badgeBorder: 'rgba(255, 77, 109, 0.54)',
  },
  magenta: {
    id: 'magenta',
    tones: { dark: '#F155A7', light: '#BE1F73' },
    name: 'Cyber Rose',
    primary: '#EC4899',
    primaryDark: '#BE185D',
    primaryGradient: ['#F472B6', '#EC4899', '#DB2777'],
    primaryLight: 'rgba(236, 72, 153, 0.22)',
    accentGlow: 'rgba(236, 72, 153, 0.42)',
    glassBorderGlow: 'rgba(236, 72, 153, 0.54)',
    badgeBg: 'rgba(236, 72, 153, 0.22)',
    badgeBorder: 'rgba(236, 72, 153, 0.54)',
  },
  sunset: {
    id: 'sunset',
    tones: { dark: '#FF7324', light: '#D9500A' },
    name: 'Sunset Flame',
    primary: '#FF640A',
    primaryDark: '#C2410C',
    primaryGradient: ['#FB923C', '#FF640A', '#EA580C'],
    primaryLight: 'rgba(255, 100, 10, 0.22)',
    accentGlow: 'rgba(255, 100, 10, 0.42)',
    glassBorderGlow: 'rgba(255, 100, 10, 0.54)',
    badgeBg: 'rgba(255, 100, 10, 0.22)',
    badgeBorder: 'rgba(255, 100, 10, 0.54)',
  },
  indigo: {
    id: 'indigo',
    tones: { dark: '#767BFF', light: '#4C45D9' },
    name: 'Celestial Indigo',
    primary: '#6366F1',
    primaryDark: '#4338CA',
    primaryGradient: ['#818CF8', '#6366F1', '#4F46E5'],
    primaryLight: 'rgba(99, 102, 241, 0.18)',
    accentGlow: 'rgba(99, 102, 241, 0.36)',
    glassBorderGlow: 'rgba(99, 102, 241, 0.50)',
    badgeBg: 'rgba(99, 102, 241, 0.20)',
    badgeBorder: 'rgba(99, 102, 241, 0.50)',
  },
};

// ── colour helpers ──────────────────────────────────────────────────────────
const hexToRgb = (hex) => {
  const h = String(hex || '').replace('#', '');
  const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h.padEnd(6, '0').slice(0, 6);
  const n = parseInt(full, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const toHex = (r, g, b) => `#${[r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('').toUpperCase()}`;
export const withAlpha = (hex, alpha) => {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
};
export const mixColors = (hexA, hexB, amount) => {
  const a = hexToRgb(hexA);
  const b = hexToRgb(hexB);
  const t = Math.max(0, Math.min(1, amount));
  return toHex(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t);
};

const relLuminance = (hex) => {
  const c = hexToRgb(hex).map((v) => {
    const x = v / 255;
    return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
export const contrastRatio = (hexA, hexB) => {
  const a = relLuminance(hexA);
  const b = relLuminance(hexB);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
};

// Per-mode accent tokens built from one calibrated tone.
const buildAccent = (palette, mode) => {
  const isLight = mode === 'light';
  const isOled = mode === 'pureBlack';
  const tone = (palette.tones && (isLight ? palette.tones.light : palette.tones.dark)) || palette.primary;
  const vividBase = palette.primary || tone;
  const deep = palette.primaryDark || mixColors(tone, '#000000', isLight ? 0.18 : 0.26);
  return {
    primary: tone,
    primaryDark: deep,
    primaryGradient: isLight
      ? [mixColors(tone, '#FFFFFF', 0.12), tone, deep]
      : [tone, vividBase, deep],
    primaryLight: withAlpha(tone, isLight ? 0.1 : (isOled ? 0.18 : 0.16)),
    accentGlow: withAlpha(vividBase, isLight ? 0.2 : 0.32),
    glassBorderGlow: withAlpha(tone, isLight ? 0.32 : 0.44),
    badgeBg: withAlpha(tone, isLight ? 0.1 : 0.18),
    badgeBorder: withAlpha(tone, isLight ? 0.28 : 0.38),
    // Readable text colour ON an accent fill: white where it has real contrast,
    // deep ink on the lighter dark-mode tones (cyan, amber, emerald, sunset...).
    onPrimary: contrastRatio('#FFFFFF', tone) >= 3 ? '#FFFFFF' : '#0B0E14',
  };
};

export const getTheme = ({ mode = 'dark', accent = 'violet' } = {}) => {
  const activeAccent = ACCENT_PALETTES[accent] || ACCENT_PALETTES.violet || ACCENT_PALETTES.amber || ACCENT_PALETTES.sapphire;
  const isPureBlack = mode === 'pureBlack';
  const isLight = mode === 'light';
  const a = buildAccent(activeAccent, isLight ? 'light' : (isPureBlack ? 'pureBlack' : 'dark'));

  if (isLight) {
    return {
      dark: false,
      mode: 'light',
      accentKey: activeAccent.id,
      colors: {
        // Soft cool-white canvas (never stark #FFF behind content), white cards.
        background: '#F5F7FB',
        backgroundAlt: '#EDF1F7',
        backgroundGradient: ['#F7F9FC', '#F1F4F9', '#E8EDF5'],

        surface: '#FFFFFF',
        surfaceElevated: '#FFFFFF',
        surfaceGlass: 'rgba(255, 255, 255, 0.86)',
        surfaceHighlight: '#F1F4F9',
        cardBackground: '#FFFFFF',
        cardBackgroundAlt: '#F3F6FA',

        glassBackground: 'rgba(255, 255, 255, 0.74)',
        glassBorder: 'rgba(15, 23, 42, 0.07)',
        glassBorderGlow: a.glassBorderGlow,
        glassHighlight: 'rgba(255, 255, 255, 0.96)',
        glassShadow: 'rgba(15, 23, 42, 0.06)',

        text: '#111827',
        textSecondary: '#4B5565',
        textTertiary: '#8A93A3',

        primary: a.primary,
        primaryDark: a.primaryDark,
        primaryLight: a.primaryLight,
        primaryGradient: a.primaryGradient,
        onPrimary: a.onPrimary,

        secondary: a.primaryDark,
        secondaryLight: a.primaryLight,

        accent: '#64748B',
        accentLight: 'rgba(100, 116, 139, 0.08)',

        success: '#0E9F6E',
        successLight: 'rgba(14, 159, 110, 0.10)',
        successGradient: ['#16B57E', '#0B7F58'],
        error: '#D93636',
        errorLight: 'rgba(217, 54, 54, 0.09)',
        errorGradient: ['#E5484D', '#B4232A'],
        warning: '#C77700',
        warningLight: 'rgba(199, 119, 0, 0.10)',
        warningGradient: ['#E39A1C', '#B36A00'],

        border: '#E3E8F0',
        borderLight: '#EEF2F7',
        inputBackground: '#F3F6FA',

        chipNeutral: '#EAEFF5',
        pillBackground: '#EEF2F7',
        pillBorder: '#E1E6EE',

        accentGlow: a.accentGlow,
        cardShadow: 'rgba(15, 23, 42, 0.07)',

        overlay: 'rgba(15, 23, 42, 0.42)',
        overlayDark: 'rgba(0, 0, 0, 0.72)',

        heroGradient: ['transparent', 'rgba(245, 247, 251, 0.72)', '#F5F7FB'],
        heroGradientDark: ['transparent', 'rgba(0, 0, 0, 0.82)', 'rgba(0, 0, 0, 0.97)'],
        backgroundGlowGradient: [withAlpha(a.primary, 0.08), 'transparent'],

        skeletonBase: '#E6EBF2',
        skeletonHighlight: '#F3F6FA',
        shimmer: ['#E6EBF2', '#F7F9FC', '#E6EBF2'],

        tabBarBackground: 'rgba(255, 255, 255, 0.94)',
        tabBarBorder: 'rgba(15, 23, 42, 0.07)',

        gold: '#C98A00',
        goldGradient: ['#E5A50A', '#C27C00'],
        purple: '#5B54E0',
        pink: '#D02F7D',
        cyan: '#0A8396',
      },
    };
  }

  // Dark: deep blue-black "cinema" canvas with clearly stepped surfaces.
  // AMOLED: true #000 canvas (pixels off), neutral lifted surfaces, off-white text.
  const bg = isPureBlack ? '#000000' : '#07090E';
  const bgAlt = isPureBlack ? '#060607' : '#0B0E15';
  const bgGrad = isPureBlack ? ['#000000', '#040405', '#09090B'] : ['#07090E', '#0B0E15', '#10141E'];
  const surface = isPureBlack ? '#0C0C0E' : '#0F131C';
  const surfaceElevated = isPureBlack ? '#141417' : '#161B27';
  const surfaceHighlight = isPureBlack ? '#1C1C20' : '#1E2433';
  const glassBg = isPureBlack ? 'rgba(14, 14, 17, 0.88)' : 'rgba(16, 20, 30, 0.84)';

  return {
    dark: true,
    mode: isPureBlack ? 'pureBlack' : 'dark',
    accentKey: activeAccent.id,
    colors: {
      background: bg,
      backgroundAlt: bgAlt,
      backgroundGradient: bgGrad,

      surface: surface,
      surfaceElevated: surfaceElevated,
      surfaceGlass: glassBg,
      surfaceHighlight: surfaceHighlight,
      cardBackground: surface,
      cardBackgroundAlt: surfaceElevated,

      glassBackground: glassBg,
      glassBorder: isPureBlack ? 'rgba(255, 255, 255, 0.07)' : 'rgba(255, 255, 255, 0.08)',
      glassBorderGlow: a.glassBorderGlow,
      glassHighlight: 'rgba(255, 255, 255, 0.05)',
      glassShadow: 'rgba(0, 0, 0, 0.55)',

      // Off-white text: avoids halation on black, still > 15:1 contrast.
      text: isPureBlack ? '#E8E8EC' : '#EEF1F6',
      textSecondary: isPureBlack ? '#A1A1AA' : '#A3ACBD',
      textTertiary: isPureBlack ? '#6E6E78' : '#6B7588',

      primary: a.primary,
      primaryDark: a.primaryDark,
      primaryLight: a.primaryLight,
      primaryGradient: a.primaryGradient,
      onPrimary: a.onPrimary,

      secondary: a.primaryDark,
      secondaryLight: a.primaryLight,

      accent: isPureBlack ? '#A1A1AA' : '#A3ACBD',
      accentLight: 'rgba(163, 172, 189, 0.10)',

      // Softened status colours (no neon on dark).
      success: '#3CC796',
      successLight: 'rgba(60, 199, 150, 0.13)',
      successGradient: ['#4FD3A4', '#23A577'],
      error: '#F06470',
      errorLight: 'rgba(240, 100, 112, 0.13)',
      errorGradient: ['#F47A84', '#D64552'],
      warning: '#F3B54A',
      warningLight: 'rgba(243, 181, 74, 0.13)',
      warningGradient: ['#F6C468', '#DE9A25'],

      border: isPureBlack ? '#1D1D21' : 'rgba(255, 255, 255, 0.07)',
      borderLight: isPureBlack ? '#16161A' : 'rgba(255, 255, 255, 0.04)',
      inputBackground: isPureBlack ? '#111114' : '#121723',

      chipNeutral: isPureBlack ? '#151518' : 'rgba(255, 255, 255, 0.06)',
      pillBackground: isPureBlack ? '#111114' : 'rgba(255, 255, 255, 0.055)',
      pillBorder: isPureBlack ? '#202025' : 'rgba(255, 255, 255, 0.08)',

      accentGlow: a.accentGlow,
      cardShadow: 'rgba(0, 0, 0, 0.55)',

      overlay: isPureBlack ? 'rgba(0, 0, 0, 0.9)' : 'rgba(7, 9, 14, 0.9)',
      overlayDark: 'rgba(0, 0, 0, 0.95)',

      heroGradient: ['transparent', isPureBlack ? 'rgba(0, 0, 0, 0.72)' : 'rgba(7, 9, 14, 0.45)', isPureBlack ? 'rgba(0, 0, 0, 0.94)' : 'rgba(7, 9, 14, 0.88)', bg],
      heroGradientDark: ['transparent', 'rgba(0, 0, 0, 0.88)', 'rgba(0, 0, 0, 0.98)'],
      backgroundGlowGradient: [withAlpha(a.primary, isPureBlack ? 0.1 : 0.12), 'transparent'],

      skeletonBase: isPureBlack ? '#121215' : '#121723',
      skeletonHighlight: isPureBlack ? '#1C1C20' : '#1B2232',
      shimmer: [bgAlt, isPureBlack ? '#18181C' : '#161B27', bgAlt],

      tabBarBackground: isPureBlack ? 'rgba(0, 0, 0, 0.96)' : 'rgba(7, 9, 14, 0.95)',
      tabBarBorder: isPureBlack ? 'rgba(255, 255, 255, 0.06)' : 'rgba(255, 255, 255, 0.07)',

      gold: '#F2C14E',
      goldGradient: ['#F6D06E', '#DDA82E'],
      purple: '#8389F4',
      pink: '#EC6FB1',
      cyan: '#3CC6DA',
    },
  };
};

export const lightTheme = getTheme({ mode: 'light', accent: 'amber' });
export const darkTheme = getTheme({ mode: 'dark', accent: 'amber' });

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  xxxl: 32,
};

export const borderRadius = {
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  full: 999,
};

export const typography = {
  hero: { fontFamily: 'Inter-Bold', fontSize: 28, fontWeight: '700', letterSpacing: -0.2, lineHeight: 34 },
  h1: { fontFamily: 'Inter-Bold', fontSize: 24, fontWeight: '700', letterSpacing: -0.2, lineHeight: 30 },
  h2: { fontFamily: 'Inter-SemiBold', fontSize: 20, fontWeight: '600', lineHeight: 26 },
  h3: { fontFamily: 'Inter-SemiBold', fontSize: 17, fontWeight: '600', lineHeight: 22 },
  body: { fontFamily: 'Inter-Regular', fontSize: 15, fontWeight: '400', lineHeight: 20 },
  bodySmall: { fontFamily: 'Inter-Regular', fontSize: 13, fontWeight: '400', lineHeight: 18 },
  caption: { fontFamily: 'Inter-Regular', fontSize: 11, fontWeight: '400', lineHeight: 15 },
  label: { fontFamily: 'Inter-Medium', fontSize: 11, fontWeight: '500', letterSpacing: 0.1, lineHeight: 14 },
};

export const timeAgo = (timestamp) => {
  if (!timestamp) return '';
  const time = typeof timestamp === 'number' ? timestamp : new Date(timestamp).getTime();
  if (isNaN(time) || time <= 0) return '';
  const s = Math.floor((Date.now() - time) / 1000);
  if (s < 60) return 'just now';
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24);
  if (d < 7) return `${d}d ago`;
  return new Date(time).toLocaleDateString();
};
