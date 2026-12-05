import { ACCENT_PALETTES, getTheme } from '../../src/styles/theme';
import { readPlayerSource } from '../helpers/readPlayerSource';

describe('Theme and Toggle Polish Unit Tests', () => {
  describe('Modern Streaming Accent Palettes', () => {
    it('contains all curated accent palettes including modern additions', () => {
      // Existing palettes preserved
      expect(ACCENT_PALETTES.amber).toBeDefined();
      expect(ACCENT_PALETTES.violet).toBeDefined();
      expect(ACCENT_PALETTES.sapphire).toBeDefined();
      expect(ACCENT_PALETTES.cyan).toBeDefined();
      expect(ACCENT_PALETTES.emerald).toBeDefined();
      expect(ACCENT_PALETTES.crimson).toBeDefined();

      // New modern streaming palettes
      expect(ACCENT_PALETTES.coral).toBeDefined();
      expect(ACCENT_PALETTES.coral.name).toBe('Neon Coral');
      expect(ACCENT_PALETTES.coral.primary).toBe('#FF4D6D');
      expect(Array.isArray(ACCENT_PALETTES.coral.primaryGradient)).toBe(true);

      expect(ACCENT_PALETTES.magenta).toBeDefined();
      expect(ACCENT_PALETTES.magenta.name).toBe('Cyber Rose');
      expect(ACCENT_PALETTES.magenta.primary).toBe('#EC4899');

      expect(ACCENT_PALETTES.sunset).toBeDefined();
      expect(ACCENT_PALETTES.sunset.name).toBe('Sunset Flame');
      expect(ACCENT_PALETTES.sunset.primary).toBe('#FF640A');

      expect(ACCENT_PALETTES.indigo).toBeDefined();
      expect(ACCENT_PALETTES.indigo.name).toBe('Celestial Indigo');
      expect(ACCENT_PALETTES.indigo.primary).toBe('#6366F1');
    });

    it('generates dark and OLED themes with new accents correctly', () => {
      const coralDark = getTheme({ mode: 'dark', accent: 'coral' });
      // v8: dark/AMOLED use the calibrated (softened) tone, not the raw brand swatch
      expect(coralDark.colors.primary).toBe(ACCENT_PALETTES.coral.tones.dark);
      expect(coralDark.colors.background).toBe('#07090E');

      const sunsetOled = getTheme({ mode: 'pureBlack', accent: 'sunset' });
      expect(sunsetOled.colors.primary).toBe(ACCENT_PALETTES.sunset.tones.dark);
      expect(sunsetOled.colors.background).toBe('#000000');
    });
  });

  describe('Player Sudden Pause & Silent Stall Protections', () => {
    const playerCode = readPlayerSource();

    it('manages keep-awake on isPlaying without a dead 30-minute inactivity sleep interval', () => {
      expect(playerCode).toContain("activateKeepAwakeAsync('streamer-player')");
      expect(playerCode).toContain("deactivateKeepAwake('streamer-player')");
      expect(playerCode).not.toContain('INACTIVITY_SLEEP_TIMEOUT_MS');
    });

    it('includes active playback stall watchdog with buffering spinner and auto-recovery', () => {
      expect(playerCode).toContain('Active playback stall watchdog');
      expect(playerCode).toContain('stalledDurationMs >= 2500');
      expect(playerCode).toContain('isStallBufferingRef.current = true');
      expect(playerCode).toContain('setIsBuffering(true)');
      expect(playerCode).toContain('handleResumeStall(false)');
    });

    it('shows buffering spinner and recovers stream on premature onVlcEnd', () => {
      expect(playerCode).toContain('onVlcEnd ignored: Stream stopped prematurely');
      expect(playerCode).toContain('setRetryKey((k) => k + 1);');
    });
  });
});
