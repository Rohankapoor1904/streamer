// ─────────────────────────────────────────────────────────────────────────────
// ADM Design System (v7.0 — Appllama Benchmark Streaming Architecture)
// Sleek, native-fidelity streaming design system: continuous rounded squircles,
// smooth action pills, rich midnight iris canvas, and vibrant electric violet.
// ─────────────────────────────────────────────────────────────────────────────

export const ACCENT_PALETTES = {
  violet: {
    id: 'violet',
    name: 'Electric Violet',
    primary: '#8B5CF6',
    primaryDark: '#7C3AED',
    primaryGradient: ['#A78BFA', '#8B5CF6', '#7C3AED'],
    primaryLight: 'rgba(139, 92, 246, 0.15)',
    accentGlow: 'rgba(139, 92, 246, 0.25)',
    glassBorderGlow: 'rgba(139, 92, 246, 0.35)',
    badgeBg: 'rgba(139, 92, 246, 0.18)',
    badgeBorder: 'rgba(139, 92, 246, 0.38)',
  },
  sapphire: {
    id: 'sapphire',
    name: 'Electric Sapphire',
    primary: '#3B82F6',
    primaryDark: '#2563EB',
    primaryGradient: ['#38BDF8', '#3B82F6', '#2563EB'],
    primaryLight: 'rgba(59, 130, 246, 0.15)',
    accentGlow: 'rgba(59, 130, 246, 0.25)',
    glassBorderGlow: 'rgba(59, 130, 246, 0.35)',
    badgeBg: 'rgba(59, 130, 246, 0.15)',
    badgeBorder: 'rgba(59, 130, 246, 0.35)',
  },
  cyan: {
    id: 'cyan',
    name: 'Hyper Cyan',
    primary: '#06B6D4',
    primaryDark: '#0891B2',
    primaryGradient: ['#22D3EE', '#06B6D4', '#0891B2'],
    primaryLight: 'rgba(6, 182, 212, 0.15)',
    accentGlow: 'rgba(6, 182, 212, 0.25)',
    glassBorderGlow: 'rgba(6, 182, 212, 0.35)',
    badgeBg: 'rgba(6, 182, 212, 0.15)',
    badgeBorder: 'rgba(6, 182, 212, 0.35)',
  },
  emerald: {
    id: 'emerald',
    name: 'Emerald Mint',
    primary: '#10B981',
    primaryDark: '#059669',
    primaryGradient: ['#34D399', '#10B981', '#059669'],
    primaryLight: 'rgba(16, 185, 129, 0.15)',
    accentGlow: 'rgba(16, 185, 129, 0.25)',
    glassBorderGlow: 'rgba(16, 185, 129, 0.35)',
    badgeBg: 'rgba(16, 185, 129, 0.15)',
    badgeBorder: 'rgba(16, 185, 129, 0.35)',
  },
  amber: {
    id: 'amber',
    name: 'Cinema Amber',
    primary: '#F59E0B',
    primaryDark: '#D97706',
    primaryGradient: ['#FBBF24', '#F59E0B', '#D97706'],
    primaryLight: 'rgba(245, 158, 11, 0.15)',
    accentGlow: 'rgba(245, 158, 11, 0.25)',
    glassBorderGlow: 'rgba(245, 158, 11, 0.35)',
    badgeBg: 'rgba(245, 158, 11, 0.15)',
    badgeBorder: 'rgba(245, 158, 11, 0.35)',
  },
  crimson: {
    id: 'crimson',
    name: 'Film Red',
    primary: '#EF4444',
    primaryDark: '#DC2626',
    primaryGradient: ['#F87171', '#EF4444', '#DC2626'],
    primaryLight: 'rgba(239, 68, 68, 0.15)',
    accentGlow: 'rgba(239, 68, 68, 0.25)',
    glassBorderGlow: 'rgba(239, 68, 68, 0.35)',
    badgeBg: 'rgba(239, 68, 68, 0.15)',
    badgeBorder: 'rgba(239, 68, 68, 0.35)',
  },
};

export const getTheme = ({ mode = 'dark', accent = 'violet' } = {}) => {
  const activeAccent = ACCENT_PALETTES[accent] || ACCENT_PALETTES.violet || ACCENT_PALETTES.sapphire;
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

  // Dark or OLED Pure Black (Appllama Benchmark Streaming Aesthetic - Midnight Iris)
  const bg = isPureBlack ? '#000000' : '#0D0B14';
  const bgAlt = isPureBlack ? '#050505' : '#131020';
  const bgGrad = isPureBlack ? ['#000000', '#050505', '#0A0A0A'] : ['#0D0B14', '#120F1D', '#181427'];
  const surface = isPureBlack ? '#0A0A0A' : '#181428';
  const surfaceElevated = isPureBlack ? '#121212' : '#221D38';
  const glassBg = isPureBlack ? '#0A0A0A' : '#181428';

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
      cardBackground: isPureBlack ? '#0A0A0A' : '#181428',
      cardBackgroundAlt: isPureBlack ? '#121212' : '#221D38',

      glassBackground: glassBg,
      glassBorder: 'rgba(255, 255, 255, 0.09)',
      glassBorderGlow: activeAccent.glassBorderGlow,
      glassHighlight: 'rgba(255, 255, 255, 0.05)',
      glassShadow: 'rgba(0, 0, 0, 0.45)',

      text: '#F8FAFC',
      textSecondary: '#C4B5FD',
      textTertiary: '#8B84A6',

      primary: activeAccent.primary,
      primaryDark: activeAccent.primaryDark,
      primaryLight: activeAccent.primaryLight,
      primaryGradient: activeAccent.primaryGradient,

      secondary: activeAccent.primaryDark,
      secondaryLight: activeAccent.primaryLight,

      accent: '#C4B5FD',
      accentLight: 'rgba(196, 181, 253, 0.12)',

      success: '#10B981',
      successLight: 'rgba(16, 185, 129, 0.14)',
      successGradient: ['#10B981', '#059669'],
      error: '#EF4444',
      errorLight: 'rgba(239, 68, 68, 0.14)',
      errorGradient: ['#EF4444', '#DC2626'],
      warning: '#F59E0B',
      warningLight: 'rgba(245, 158, 11, 0.14)',
      warningGradient: ['#F59E0B', '#D97706'],

      border: isPureBlack ? '#171717' : 'rgba(255, 255, 255, 0.09)',
      borderLight: isPureBlack ? '#222222' : 'rgba(255, 255, 255, 0.05)',
      inputBackground: isPureBlack ? '#101010' : '#1A162B',

      chipNeutral: isPureBlack ? '#141414' : '#1E1933',
      pillBackground: isPureBlack ? '#0E0E0E' : '#1E1933',
      pillBorder: isPureBlack ? '#1C1C1C' : 'rgba(255, 255, 255, 0.10)',

      accentGlow: activeAccent.accentGlow,
      cardShadow: 'rgba(0, 0, 0, 0.45)',

      overlay: 'rgba(13, 11, 20, 0.90)',
      overlayDark: 'rgba(0, 0, 0, 0.96)',

      heroGradient: ['transparent', isPureBlack ? 'rgba(0, 0, 0, 0.75)' : 'rgba(13, 11, 20, 0.75)', bg],
      heroGradientDark: ['transparent', 'rgba(0, 0, 0, 0.90)', 'rgba(0, 0, 0, 0.99)'],
      backgroundGlowGradient: ['transparent', 'transparent'],

      skeletonBase: isPureBlack ? '#141414' : '#1A162B',
      skeletonHighlight: isPureBlack ? '#202020' : '#272140',
      shimmer: [bgAlt, isPureBlack ? '#1A1A1A' : '#231D3A', bgAlt],

      tabBarBackground: isPureBlack ? 'rgba(0, 0, 0, 0.95)' : 'rgba(13, 11, 20, 0.95)',
      tabBarBorder: 'rgba(255, 255, 255, 0.08)',

      gold: '#F59E0B',
      goldGradient: ['#FBBF24', '#D97706'],
      purple: '#6366F1',
      pink: '#EC4899',
      cyan: '#06B6D4',
    },
  };
};

export const lightTheme = getTheme({ mode: 'light', accent: 'sapphire' });
export const darkTheme = getTheme({ mode: 'dark', accent: 'sapphire' });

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
