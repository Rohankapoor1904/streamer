// ─────────────────────────────────────────────────────────────────────────────
// ADM Design System (v7.2 — Cinematic Obsidian Streaming Architecture)
// Inspired by Apple TV+, HBO Max, and Netflix: pristine deep-space obsidian (#07090E),
// multi-layer elevated carbon surfaces, razor-sharp Slate typography (#F8FAFC, #94A3B8),
// hairline glass borders, and studio-grade dynamic accents.
// ─────────────────────────────────────────────────────────────────────────────

export const ACCENT_PALETTES = {
  violet: {
    id: 'violet',
    name: 'Electric Violet',
    primary: '#8B5CF6',
    primaryDark: '#6D28D9',
    primaryGradient: ['#A78BFA', '#8B5CF6', '#6D28D9'],
    primaryLight: 'rgba(139, 92, 246, 0.18)',
    accentGlow: 'rgba(139, 92, 246, 0.36)',
    glassBorderGlow: 'rgba(139, 92, 246, 0.50)',
    badgeBg: 'rgba(139, 92, 246, 0.20)',
    badgeBorder: 'rgba(139, 92, 246, 0.50)',
  },
  crimson: {
    id: 'crimson',
    name: 'Film Red',
    primary: '#E50914',
    primaryDark: '#B80710',
    primaryGradient: ['#FF2E3B', '#E50914', '#990000'],
    primaryLight: 'rgba(229, 9, 20, 0.18)',
    accentGlow: 'rgba(229, 9, 20, 0.38)',
    glassBorderGlow: 'rgba(229, 9, 20, 0.50)',
    badgeBg: 'rgba(229, 9, 20, 0.20)',
    badgeBorder: 'rgba(229, 9, 20, 0.50)',
  },
  cyan: {
    id: 'cyan',
    name: 'Hyper Cyan',
    primary: '#06B6D4',
    primaryDark: '#0E7490',
    primaryGradient: ['#22D3EE', '#06B6D4', '#0891B2'],
    primaryLight: 'rgba(6, 182, 212, 0.18)',
    accentGlow: 'rgba(6, 182, 212, 0.36)',
    glassBorderGlow: 'rgba(6, 182, 212, 0.50)',
    badgeBg: 'rgba(6, 182, 212, 0.20)',
    badgeBorder: 'rgba(6, 182, 212, 0.50)',
  },
  sapphire: {
    id: 'sapphire',
    name: 'Electric Sapphire',
    primary: '#3B82F6',
    primaryDark: '#1D4ED8',
    primaryGradient: ['#60A5FA', '#3B82F6', '#1E40AF'],
    primaryLight: 'rgba(59, 130, 246, 0.18)',
    accentGlow: 'rgba(59, 130, 246, 0.36)',
    glassBorderGlow: 'rgba(59, 130, 246, 0.50)',
    badgeBg: 'rgba(59, 130, 246, 0.20)',
    badgeBorder: 'rgba(59, 130, 246, 0.50)',
  },
  emerald: {
    id: 'emerald',
    name: 'Emerald Mint',
    primary: '#10B981',
    primaryDark: '#047857',
    primaryGradient: ['#34D399', '#10B981', '#059669'],
    primaryLight: 'rgba(16, 185, 129, 0.18)',
    accentGlow: 'rgba(16, 185, 129, 0.34)',
    glassBorderGlow: 'rgba(16, 185, 129, 0.50)',
    badgeBg: 'rgba(16, 185, 129, 0.20)',
    badgeBorder: 'rgba(16, 185, 129, 0.50)',
  },
  amber: {
    id: 'amber',
    name: 'Cinema Amber',
    primary: '#F59E0B',
    primaryDark: '#B45309',
    primaryGradient: ['#FBBF24', '#F59E0B', '#D97706'],
    primaryLight: 'rgba(245, 158, 11, 0.18)',
    accentGlow: 'rgba(245, 158, 11, 0.34)',
    glassBorderGlow: 'rgba(245, 158, 11, 0.50)',
    badgeBg: 'rgba(245, 158, 11, 0.20)',
    badgeBorder: 'rgba(245, 158, 11, 0.50)',
  },
  coral: {
    id: 'coral',
    name: 'Neon Coral',
    primary: '#FF4D6D',
    primaryDark: '#C9184A',
    primaryGradient: ['#FF758F', '#FF4D6D', '#C9184A'],
    primaryLight: 'rgba(255, 77, 109, 0.18)',
    accentGlow: 'rgba(255, 77, 109, 0.36)',
    glassBorderGlow: 'rgba(255, 77, 109, 0.50)',
    badgeBg: 'rgba(255, 77, 109, 0.20)',
    badgeBorder: 'rgba(255, 77, 109, 0.50)',
  },
  magenta: {
    id: 'magenta',
    name: 'Cyber Rose',
    primary: '#EC4899',
    primaryDark: '#BE185D',
    primaryGradient: ['#F472B6', '#EC4899', '#DB2777'],
    primaryLight: 'rgba(236, 72, 153, 0.18)',
    accentGlow: 'rgba(236, 72, 153, 0.36)',
    glassBorderGlow: 'rgba(236, 72, 153, 0.50)',
    badgeBg: 'rgba(236, 72, 153, 0.20)',
    badgeBorder: 'rgba(236, 72, 153, 0.50)',
  },
  sunset: {
    id: 'sunset',
    name: 'Sunset Flame',
    primary: '#FF640A',
    primaryDark: '#C2410C',
    primaryGradient: ['#FB923C', '#FF640A', '#EA580C'],
    primaryLight: 'rgba(255, 100, 10, 0.18)',
    accentGlow: 'rgba(255, 100, 10, 0.36)',
    glassBorderGlow: 'rgba(255, 100, 10, 0.50)',
    badgeBg: 'rgba(255, 100, 10, 0.20)',
    badgeBorder: 'rgba(255, 100, 10, 0.50)',
  },
  indigo: {
    id: 'indigo',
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

export const getTheme = ({ mode = 'dark', accent = 'violet' } = {}) => {
  const activeAccent = ACCENT_PALETTES[accent] || ACCENT_PALETTES.violet || ACCENT_PALETTES.amber || ACCENT_PALETTES.sapphire;
  const isPureBlack = mode === 'pureBlack';
  const isLight = mode === 'light';

  if (isLight) {
    return {
      dark: false,
      mode: 'light',
      accentKey: activeAccent.id,
      colors: {
        background: '#F8FAFC',
        backgroundAlt: '#F1F5F9',
        backgroundGradient: ['#F8FAFC', '#F1F5F9', '#E2E8F0'],

        surface: '#FFFFFF',
        surfaceElevated: '#F8FAFC',
        surfaceGlass: 'rgba(255, 255, 255, 0.85)',
        cardBackground: '#FFFFFF',
        cardBackgroundAlt: '#F1F5F9',

        glassBackground: 'rgba(255, 255, 255, 0.70)',
        glassBorder: 'rgba(226, 232, 240, 0.80)',
        glassBorderGlow: activeAccent.glassBorderGlow,
        glassHighlight: 'rgba(255, 255, 255, 0.95)',
        glassShadow: 'rgba(15, 23, 42, 0.06)',

        text: '#0F172A',
        textSecondary: '#475569',
        textTertiary: '#94A3B8',

        primary: activeAccent.primary,
        primaryDark: activeAccent.primaryDark,
        primaryLight: activeAccent.primaryLight,
        primaryGradient: activeAccent.primaryGradient,

        secondary: activeAccent.primaryDark,
        secondaryLight: activeAccent.primaryLight,

        accent: '#64748B',
        accentLight: 'rgba(100, 116, 139, 0.08)',

        success: '#10B981',
        successLight: 'rgba(16, 185, 129, 0.10)',
        successGradient: ['#10B981', '#047857'],
        error: '#EF4444',
        errorLight: 'rgba(239, 68, 68, 0.10)',
        errorGradient: ['#EF4444', '#B91C1C'],
        warning: '#F59E0B',
        warningLight: 'rgba(245, 158, 11, 0.10)',
        warningGradient: ['#F59E0B', '#B45309'],

        border: '#E2E8F0',
        borderLight: '#F1F5F9',
        inputBackground: '#F8FAFC',

        chipNeutral: '#E2E8F0',
        pillBackground: '#F1F5F9',
        pillBorder: '#E2E8F0',

        accentGlow: activeAccent.accentGlow,
        cardShadow: 'rgba(15, 23, 42, 0.06)',

        overlay: 'rgba(15, 23, 42, 0.45)',
        overlayDark: 'rgba(0, 0, 0, 0.75)',

        heroGradient: ['transparent', 'rgba(248, 250, 252, 0.75)', '#F8FAFC'],
        heroGradientDark: ['transparent', 'rgba(0, 0, 0, 0.85)', 'rgba(0, 0, 0, 0.98)'],
        backgroundGlowGradient: [activeAccent.primaryLight, 'transparent'],

        skeletonBase: '#E2E8F0',
        skeletonHighlight: '#F1F5F9',
        shimmer: ['#E2E8F0', '#F8FAFC', '#E2E8F0'],

        tabBarBackground: 'rgba(255, 255, 255, 0.92)',
        tabBarBorder: 'rgba(15, 23, 42, 0.08)',

        gold: '#F59E0B',
        goldGradient: ['#F59E0B', '#D97706'],
        purple: '#6366F1',
        pink: '#EC4899',
        cyan: '#06B6D4',
      },
    };
  }

  // Cinematic Obsidian Dark & Pure OLED Black
  const bg = isPureBlack ? '#000000' : '#07090E';
  const bgAlt = isPureBlack ? '#050505' : '#0B0F17';
  const bgGrad = isPureBlack ? ['#000000', '#050505', '#0A0A0A'] : ['#07090E', '#0B0F17', '#101522'];
  const surface = isPureBlack ? '#0A0A0A' : '#0F1420';
  const surfaceElevated = isPureBlack ? '#121212' : '#161D2D';
  const surfaceHighlight = isPureBlack ? '#1A1A1A' : '#1E2638';
  const glassBg = isPureBlack ? 'rgba(10, 10, 10, 0.88)' : 'rgba(15, 20, 32, 0.82)';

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
      glassBorder: 'rgba(255, 255, 255, 0.09)',
      glassBorderGlow: activeAccent.glassBorderGlow,
      glassHighlight: 'rgba(255, 255, 255, 0.06)',
      glassShadow: 'rgba(0, 0, 0, 0.60)',

      text: '#F8FAFC',
      textSecondary: '#94A3B8',
      textTertiary: '#64748B',

      primary: activeAccent.primary,
      primaryDark: activeAccent.primaryDark,
      primaryLight: activeAccent.primaryLight,
      primaryGradient: activeAccent.primaryGradient,

      secondary: activeAccent.primaryDark,
      secondaryLight: activeAccent.primaryLight,

      accent: '#94A3B8',
      accentLight: 'rgba(148, 163, 184, 0.12)',

      success: '#10B981',
      successLight: 'rgba(16, 185, 129, 0.14)',
      successGradient: ['#10B981', '#059669'],
      error: '#EF4444',
      errorLight: 'rgba(239, 68, 68, 0.14)',
      errorGradient: ['#EF4444', '#DC2626'],
      warning: '#F59E0B',
      warningLight: 'rgba(245, 158, 11, 0.14)',
      warningGradient: ['#F59E0B', '#D97706'],

      border: isPureBlack ? '#171717' : 'rgba(255, 255, 255, 0.08)',
      borderLight: isPureBlack ? '#222222' : 'rgba(255, 255, 255, 0.04)',
      inputBackground: isPureBlack ? '#101010' : '#111622',

      chipNeutral: isPureBlack ? '#141414' : 'rgba(255, 255, 255, 0.06)',
      pillBackground: isPureBlack ? '#0E0E0E' : 'rgba(255, 255, 255, 0.06)',
      pillBorder: isPureBlack ? '#1C1C1C' : 'rgba(255, 255, 255, 0.09)',

      accentGlow: activeAccent.accentGlow,
      cardShadow: 'rgba(0, 0, 0, 0.60)',

      overlay: isPureBlack ? 'rgba(0, 0, 0, 0.92)' : 'rgba(7, 9, 14, 0.92)',
      overlayDark: 'rgba(0, 0, 0, 0.96)',

      heroGradient: ['transparent', isPureBlack ? 'rgba(0, 0, 0, 0.75)' : 'rgba(7, 9, 14, 0.45)', isPureBlack ? 'rgba(0, 0, 0, 0.95)' : 'rgba(7, 9, 14, 0.88)', bg],
      heroGradientDark: ['transparent', 'rgba(0, 0, 0, 0.90)', 'rgba(0, 0, 0, 0.99)'],
      backgroundGlowGradient: [activeAccent.primaryLight, 'transparent'],

      skeletonBase: isPureBlack ? '#141414' : '#111622',
      skeletonHighlight: isPureBlack ? '#202020' : '#1B2234',
      shimmer: [bgAlt, isPureBlack ? '#1A1A1A' : '#161D2D', bgAlt],

      tabBarBackground: isPureBlack ? 'rgba(0, 0, 0, 0.95)' : 'rgba(7, 9, 14, 0.94)',
      tabBarBorder: 'rgba(255, 255, 255, 0.07)',

      gold: '#FFB800',
      goldGradient: ['#FDE047', '#EAB308'],
      purple: '#6366F1',
      pink: '#EC4899',
      cyan: '#06B6D4',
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
