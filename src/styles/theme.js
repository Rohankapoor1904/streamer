// ─────────────────────────────────────────────────────────────────────────────
// ADM Design System (v4.0 — Dynamic Glassmorphism & Accent Architecture)
// Modern cinematic dark, glass light & OLED pure-black design system.
// ─────────────────────────────────────────────────────────────────────────────

export const ACCENT_PALETTES = {
  violet: {
    id: 'violet',
    name: 'Electric Violet',
    primary: '#8B5CF6',
    primaryDark: '#7C3AED',
    primaryGradient: ['#A78BFA', '#8B5CF6', '#6D28D9'],
    primaryLight: 'rgba(139, 92, 246, 0.18)',
    accentGlow: 'rgba(139, 92, 246, 0.35)',
    glassBorderGlow: 'rgba(139, 92, 246, 0.55)',
    badgeBg: 'rgba(139, 92, 246, 0.20)',
    badgeBorder: 'rgba(139, 92, 246, 0.50)',
  },
  emerald: {
    id: 'emerald',
    name: 'Cyber Emerald',
    primary: '#34D399',
    primaryDark: '#059669',
    primaryGradient: ['#6EE7B7', '#34D399', '#059669'],
    primaryLight: 'rgba(52, 211, 153, 0.16)',
    accentGlow: 'rgba(52, 211, 153, 0.28)',
    glassBorderGlow: 'rgba(52, 211, 153, 0.50)',
    badgeBg: 'rgba(52, 211, 153, 0.18)',
    badgeBorder: 'rgba(52, 211, 153, 0.45)',
  },
  amber: {
    id: 'amber',
    name: 'Sunset Gold',
    primary: '#FBBF24',
    primaryDark: '#D97706',
    primaryGradient: ['#FDE68A', '#FBBF24', '#D97706'],
    primaryLight: 'rgba(251, 191, 36, 0.16)',
    accentGlow: 'rgba(251, 191, 36, 0.28)',
    glassBorderGlow: 'rgba(251, 191, 36, 0.50)',
    badgeBg: 'rgba(251, 191, 36, 0.18)',
    badgeBorder: 'rgba(251, 191, 36, 0.45)',
  },
  cyan: {
    id: 'cyan',
    name: 'Neon Cyan',
    primary: '#38BDF8',
    primaryDark: '#0284C7',
    primaryGradient: ['#7DD3FC', '#38BDF8', '#0284C7'],
    primaryLight: 'rgba(56, 189, 248, 0.16)',
    accentGlow: 'rgba(56, 189, 248, 0.28)',
    glassBorderGlow: 'rgba(56, 189, 248, 0.50)',
    badgeBg: 'rgba(56, 189, 248, 0.18)',
    badgeBorder: 'rgba(56, 189, 248, 0.45)',
  },
  crimson: {
    id: 'crimson',
    name: 'Crimson Ruby',
    primary: '#F87171',
    primaryDark: '#DC2626',
    primaryGradient: ['#FCA5A5', '#F87171', '#DC2626'],
    primaryLight: 'rgba(248, 113, 113, 0.16)',
    accentGlow: 'rgba(248, 113, 113, 0.28)',
    glassBorderGlow: 'rgba(248, 113, 113, 0.50)',
    badgeBg: 'rgba(248, 113, 113, 0.18)',
    badgeBorder: 'rgba(248, 113, 113, 0.45)',
  },
  sapphire: {
    id: 'sapphire',
    name: 'Royal Sapphire',
    primary: '#818CF8',
    primaryDark: '#4F46E5',
    primaryGradient: ['#A5B4FC', '#818CF8', '#4F46E5'],
    primaryLight: 'rgba(129, 140, 248, 0.16)',
    accentGlow: 'rgba(129, 140, 248, 0.28)',
    glassBorderGlow: 'rgba(129, 140, 248, 0.50)',
    badgeBg: 'rgba(129, 140, 248, 0.18)',
    badgeBorder: 'rgba(129, 140, 248, 0.45)',
  },
};

export const getTheme = ({ mode = 'dark', accent = 'violet' } = {}) => {
  const activeAccent = ACCENT_PALETTES[accent] || ACCENT_PALETTES.violet;
  const isPureBlack = mode === 'pureBlack';
  const isLight = mode === 'light';
  const isDark = !isLight;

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

  // Dark or OLED Pure Black (Apple TV / Cinematic Obsidian Aesthetic)
  const bg = isPureBlack ? '#000000' : '#0A0B0E';
  const bgAlt = isPureBlack ? '#050505' : '#14161D';
  const bgGrad = isPureBlack ? ['#000000', '#050505', '#0A0A0A'] : ['#0A0B0E', '#14161D', '#1B1E28'];
  const surface = isPureBlack ? '#0A0A0A' : '#14161D';
  const surfaceElevated = isPureBlack ? '#121212' : '#1B1E28';
  const glassBg = isPureBlack ? 'rgba(10, 10, 10, 0.85)' : 'rgba(20, 22, 29, 0.78)';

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
      cardBackground: isPureBlack ? '#0A0A0A' : '#14161D',
      cardBackgroundAlt: isPureBlack ? '#121212' : '#1B1E28',

      glassBackground: glassBg,
      glassBorder: 'rgba(255, 255, 255, 0.12)',
      glassBorderGlow: activeAccent.glassBorderGlow,
      glassHighlight: 'rgba(255, 255, 255, 0.16)',
      glassShadow: 'rgba(0, 0, 0, 0.55)',

      text: '#FFFFFF',
      textSecondary: '#A1A8BA',
      textTertiary: '#6B7280',

      primary: activeAccent.primary,
      primaryDark: activeAccent.primaryDark,
      primaryLight: activeAccent.primaryLight,
      primaryGradient: activeAccent.primaryGradient,

      secondary: activeAccent.primaryDark,
      secondaryLight: activeAccent.primaryLight,

      accent: '#8EAEC6',
      accentLight: 'rgba(142, 174, 198, 0.10)',

      success: '#10B981',
      successLight: 'rgba(16, 185, 129, 0.14)',
      successGradient: ['#10B981', '#047857'],
      error: '#EF4444',
      errorLight: 'rgba(239, 68, 68, 0.14)',
      errorGradient: ['#EF4444', '#B91C1C'],
      warning: '#F59E0B',
      warningLight: 'rgba(245, 158, 11, 0.14)',
      warningGradient: ['#F59E0B', '#B45309'],

      border: isPureBlack ? '#1A1A1A' : '#1F2432',
      borderLight: isPureBlack ? '#262626' : '#2A3042',
      inputBackground: isPureBlack ? 'rgba(20, 20, 20, 0.80)' : 'rgba(20, 22, 29, 0.85)',

      chipNeutral: isPureBlack ? '#171717' : '#1C202C',
      pillBackground: isPureBlack ? '#0E0E0E' : '#14161D',
      pillBorder: isPureBlack ? '#1F1F1F' : 'rgba(255, 255, 255, 0.10)',

      accentGlow: activeAccent.accentGlow,
      cardShadow: 'rgba(0, 0, 0, 0.55)',

      overlay: 'rgba(10, 11, 14, 0.90)',
      overlayDark: 'rgba(0, 0, 0, 0.96)',

      heroGradient: ['transparent', isPureBlack ? 'rgba(0, 0, 0, 0.75)' : 'rgba(10, 11, 14, 0.75)', bg],
      heroGradientDark: ['transparent', 'rgba(0, 0, 0, 0.90)', 'rgba(0, 0, 0, 0.99)'],
      backgroundGlowGradient: [activeAccent.primaryLight, 'transparent'],

      skeletonBase: isPureBlack ? '#171717' : '#191C26',
      skeletonHighlight: isPureBlack ? '#262626' : '#242838',
      shimmer: [bgAlt, isPureBlack ? '#1F1F1F' : '#1F2432', bgAlt],

      tabBarBackground: isPureBlack ? 'rgba(0, 0, 0, 0.92)' : 'rgba(10, 11, 14, 0.90)',
      tabBarBorder: 'rgba(255, 255, 255, 0.06)',

      gold: '#E5C158',
      goldGradient: ['#E5C158', activeAccent.primaryDark],
      purple: '#6366F1',
      pink: '#EC4899',
      cyan: '#06B6D4',
    },
  };
};

export const lightTheme = getTheme({ mode: 'light', accent: 'violet' });
export const darkTheme = getTheme({ mode: 'dark', accent: 'violet' });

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
  hero: { fontFamily: 'Inter-ExtraBold', fontSize: 28, fontWeight: '800', letterSpacing: -0.5, lineHeight: 34 },
  h1: { fontFamily: 'Inter-Bold', fontSize: 24, fontWeight: '800', letterSpacing: -0.3, lineHeight: 30 },
  h2: { fontFamily: 'Inter-Bold', fontSize: 20, fontWeight: '700', lineHeight: 26 },
  h3: { fontFamily: 'Inter-SemiBold', fontSize: 17, fontWeight: '700', lineHeight: 22 },
  body: { fontFamily: 'Inter-Medium', fontSize: 15, fontWeight: '500', lineHeight: 20 },
  bodySmall: { fontFamily: 'Inter-Regular', fontSize: 13, fontWeight: '500', lineHeight: 18 },
  caption: { fontFamily: 'Inter-Regular', fontSize: 11, fontWeight: '600', lineHeight: 15 },
  label: { fontFamily: 'Inter-SemiBold', fontSize: 10, fontWeight: '700', letterSpacing: 0.5, lineHeight: 14 },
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
