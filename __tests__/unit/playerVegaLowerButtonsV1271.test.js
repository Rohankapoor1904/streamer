import fs from 'fs';
import path from 'path';
import { readPlayerSource } from '../helpers/readPlayerSource';

describe('Vega Parity & UI Bug Fixes v1.2.71', () => {
    const settingsScreenPath = path.resolve(__dirname, '../../src/screens/SettingsScreen.js');

    const playerContent = readPlayerSource();
    const settingsContent = fs.readFileSync(settingsScreenPath, 'utf8');

    describe('Item 1: Volume & Brightness HUD - Fully Transparent Boxless HUD', () => {
        it('ensures classicControlOverlayLeft and Right are completely transparent without background pill or box', () => {
            expect(playerContent).toMatch(/classicControlOverlayLeft:\s*\{[\s\S]*?backgroundColor:\s*['"]transparent['"]/);
            expect(playerContent).toMatch(/classicControlOverlayLeft:\s*\{[\s\S]*?borderWidth:\s*0/);
            expect(playerContent).toMatch(/classicControlOverlayLeft:\s*\{[\s\S]*?borderColor:\s*['"]transparent['"]/);
            expect(playerContent).toMatch(/classicControlOverlayLeft:\s*\{[\s\S]*?shadowOpacity:\s*0/);
            expect(playerContent).toMatch(/classicControlOverlayLeft:\s*\{[\s\S]*?elevation:\s*0/);

            expect(playerContent).toMatch(/classicControlOverlayRight:\s*\{[\s\S]*?backgroundColor:\s*['"]transparent['"]/);
            expect(playerContent).toMatch(/classicControlOverlayRight:\s*\{[\s\S]*?borderWidth:\s*0/);
            expect(playerContent).toMatch(/classicControlOverlayRight:\s*\{[\s\S]*?borderColor:\s*['"]transparent['"]/);
            expect(playerContent).toMatch(/classicControlOverlayRight:\s*\{[\s\S]*?shadowOpacity:\s*0/);
            expect(playerContent).toMatch(/classicControlOverlayRight:\s*\{[\s\S]*?elevation:\s*0/);
        });

        it('ensures HUD percentage text has textShadow for clear legibility over video frames', () => {
            expect(playerContent).toMatch(/classicHudPercent:\s*\{[\s\S]*?textShadowColor:/);
        });
    });

    describe('Item 2: Next Episode Transition - No Lower Progress Bar During Resolution', () => {
        it('ensures shouldShowNextEpCard hides immediately when isResolvingNextEp is true', () => {
            expect(playerContent).toMatch(/const shouldShowNextEpCard = Boolean\([\s\S]*?!isResolvingNextEp[\s\S]*?\);/);
        });

        it('no longer renders the floating "Loading next episode" banner (removed by request)', () => {
            expect(playerContent).not.toContain('style={[styles.resolvingNextEpBanner');
            expect(playerContent).not.toContain('Loading next episode…\n');
        });
    });

    describe('Item 3: Settings Screen - Wi-Fi Only & Storage Text Overlapping Fix', () => {
        it('ensures rowLabel and inner text container prevent switch overlap', () => {
            expect(settingsContent).toMatch(/rowLabel:\s*\{[\s\S]*?flex:\s*1[\s\S]*?marginRight:\s*12/);
            expect(settingsContent).toMatch(/Wi-Fi Only[\s\S]*?Download media only when connected to Wi-Fi/);
            expect(settingsContent).toMatch(/Low storage warning[\s\S]*?Warn before starting downloads/);
        });
    });

    describe('Item 4: Lower Controls - Vega Parity Flat Buttons (Image 4 Parity)', () => {
        it('ensures menuButton has transparent background and zero border (no rounded bubble)', () => {
            expect(playerContent).toMatch(/menuButton:\s*\{[\s\S]*?backgroundColor:\s*['"]transparent['"]/);
            expect(playerContent).toMatch(/menuButton:\s*\{[\s\S]*?borderWidth:\s*0/);
            expect(playerContent).toMatch(/menuButton:\s*\{[\s\S]*?borderColor:\s*['"]transparent['"]/);
            expect(playerContent).toMatch(/menuButton:\s*\{[\s\S]*?borderRadius:\s*0/);
        });

        it('renders all 7 core Vega player controls: Audio, Subtitles, Speed, PIP, Resolution, Aspect, Episodes', () => {
            expect(playerContent).toContain('accessibilityLabel="Audio Track"');
            expect(playerContent).toContain('accessibilityLabel="Subtitles"');
            expect(playerContent).toContain('accessibilityLabel="Playback Speed"');
            expect(playerContent).toContain('accessibilityLabel="Picture in Picture"');
            expect(playerContent).toContain('accessibilityLabel="Quality"');
            expect(playerContent).toContain('accessibilityLabel="Aspect Ratio"');
            expect(playerContent).toContain('accessibilityLabel="Episodes List"');
            expect(playerContent).not.toContain('accessibilityLabel="Episodes"');
        });

        it('shows None for subtitles only when neither embedded track nor external subtitle is active', () => {
            expect(playerContent).toContain('hasActiveSubtitle = selectedTextTrack !== -1 || hasExternalSubtitle');
            expect(playerContent).toContain('if (hasExternalSubtitle) {');
            expect(playerContent).toContain("return 'None';");
        });
    });

    describe('Item 5: Episode List Modal - Episode Banners & Still Fallback', () => {
        it('passes imdbId to PlayerEpisodeItem and uses Metahub CDN episode stills', () => {
            expect(playerContent).toContain('imdbId={imdbId}');
            expect(playerContent).toContain('https://episodes.metahub.space/');
        });
    });
});
