# Vega App Parity Lower Controls, Fully Boxless HUD, Settings Text Overlap Fix & Episode Banners (v1.2.71)

## Executive Summary
Version 1.2.71 addresses four primary user feedback items based on physical screenshots and Vega app parity analysis:
1. **Fully Boxless Volume & Brightness HUD**: Completely removes container background boxes (`backgroundColor: 'transparent'`), elevation, and shadows while preserving subtle text drop shadows for legibility.
2. **Next Episode Transition Polish**: Removes the lower countdown progress bar during next episode transition so only the clean floating `"Loading next episode…"` bubble indicator is displayed.
3. **Settings Screen Text & Toggle Overlap Elimination**: Fixes `SettingsScreen.js` row styling where description text ("Download media only when connected to Wi-Fi", "Low storage warning") overflowed horizontally beneath the right-aligned `Switch`.
4. **Lower Player Controls - Vega Parity (Image 4)**: Redesigns the player's bottom control row (`styles.bottomMenuRow`, `styles.menuButton`) from rounded chip/bubble pills to flat, transparent, icon + label buttons (`Audio`, `Subtitles`, `Speed`, `PIP`, `Resolution`, `Aspect`, `Episodes`) matching Vega app parity.
5. **Episode Drawer Thumbnail Enrichment**: Adds high-resolution CDN episode still fallback via Metahub (`https://episodes.metahub.space/${imdbId}/${season}/${episode}/w300.jpg`), TMDB stills, and series backdrop/poster fallbacks so episode drawer banners never display blank gray placeholders.

---

## Granular Line-Level & Cause-Level Audit Trail

### 1. Fully Boxless Volume & Brightness HUD (Vega Parity)
- **Target & Location**: `src/screens/PlayerScreen.js` lines 7452-7505 (`styles.classicControlOverlayLeft`, `styles.classicControlOverlayRight`, `styles.classicHudPercent`).
- **Root Cause & Trigger**: Even with `borderWidth: 0`, the HUD container rendered a dark rounded pill capsule (`backgroundColor: 'rgba(18, 18, 22, 0.72)'`, `shadowOpacity: 0.25`, `elevation: 0`) that appeared as an unsightly box over the video (User Screenshots 1 & 2).
- **Exact Modification**:
  - Set `backgroundColor: 'transparent'`.
  - Set `borderWidth: 0`, `borderColor: 'transparent'`.
  - Set `shadowOpacity: 0`, `elevation: 0`.
  - Enhanced `classicHudPercent` with `textShadowColor: 'rgba(0, 0, 0, 0.90)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 4` for crisp legibility over bright scenes.
- **Why Changed**: Achieves 100% boxless floating HUD parity where only the percentage text, slim track, and icon float directly over video frames.
- **Impact & Guidance**: No side effects; HUD remains non-intrusive and auto-fades after interaction.

### 2. Next Episode Lower Loading Bar Removal
- **Target & Location**: `src/screens/PlayerScreen.js` lines 1306-1315 (`shouldShowNextEpCard`), lines 4792-4800 (`handlePlayNextEpisode`), lines 5845-5878 (`resolvingNextEpBanner`).
- **Root Cause & Trigger**: When next episode was triggered, the next episode card with its bottom countdown track stayed visible while the floating "Loading next episode" bubble also rendered, creating a cluttered double-indicator layout.
- **Exact Modification**:
  - Updated `shouldShowNextEpCard` to explicitly check `!isResolvingNextEp`.
  - In `handlePlayNextEpisode`, immediately dismissed next card state (`if (nextEpKey) setDismissedNextEpKey(nextEpKey)`).
  - Maintained the floating animated bubble pill (`styles.resolvingNextEpBanner`) showing `Loading next episode…` with activity spinner.
- **Why Changed**: The user requested that when next episode is chosen, only the floating "Loading next episode" bubble is shown without any lower progress bars.
- **Impact & Guidance**: Cleaner transition experience between episodes.

### 3. Settings Screen Text & Switch Overlap Fix
- **Target & Location**: `src/screens/SettingsScreen.js` lines 411-435 (Downloads card), lines 764-766 (`styles.rowLabel`, `styles.hint`).
- **Root Cause & Trigger**: The text column in "Wi-Fi Only" and "Low storage warning" was an unconstrained `<View>` without `flex: 1`, allowing the subtitle text to extend horizontally beneath the right-aligned `Switch` (User Screenshot 3).
- **Exact Modification**:
  - Updated `styles.rowLabel`: `{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1, marginRight: 12 }`.
  - Wrapped text children in `<View style={{ flex: 1, marginRight: 8 }}>`.
  - Updated `styles.hint`: `{ fontSize: 13, lineHeight: 18, marginTop: 2 }` and removed unneeded `marginBottom: 10`.
- **Why Changed**: Guarantees that multi-line titles and descriptions cleanly wrap well before reaching the `Switch` toggle.
- **Impact & Guidance**: Eliminates layout overlap across all device widths.

### 4. Lower Player Controls - Vega Parity Flat Buttons (Image 4 Parity)
- **Target & Location**: `src/screens/PlayerScreen.js` lines 552-742 (`BottomMenuRow`), lines 7190-7225 (`styles.bottomMenuRow`, `styles.menuButton`, `styles.menuButtonActive`, `styles.menuButtonText`).
- **Root Cause & Trigger**: In our app, lower buttons were rendered as rounded bubble chips (`borderRadius: 999`, `backgroundColor: 'rgba(18, 22, 36, 0.65)'`, `borderWidth: 1.2`), whereas Vega app (Screenshot 4) uses flat, transparent, icon + label buttons.
- **Exact Modification**:
  - Re-styled `menuButton`: `backgroundColor: 'transparent'`, `borderWidth: 0`, `borderColor: 'transparent'`, `borderRadius: 0`, `paddingVertical: 6`, `paddingHorizontal: 8`, `gap: 5`.
  - Re-styled `menuButtonText`: `color: 'rgba(255, 255, 255, 0.85)'`, `fontSize: 12.5`, `fontWeight: '500'`, `letterSpacing: 0.1`.
  - Rendered all 7 core Vega player controls:
    1. **Audio**: `MaterialCommunityIcons: waveform` + Language name (e.g., `Hindi`, `English`)
    2. **Subtitles**: `MaterialCommunityIcons: subtitles-outline` + `None` (when disabled) or Language name
    3. **Speed**: `Ionicons: speedometer-outline` + `1.0x`
    4. **PIP**: `MaterialCommunityIcons: picture-in-picture-bottom-right-outline` + `PIP`
    5. **Resolution**: `MaterialCommunityIcons: high-definition` + `1080p`
    6. **Aspect**: `MaterialCommunityIcons: fit-to-screen-outline` + `Fit`
    7. **Episodes**: `MaterialCommunityIcons: playlist-play` + `Episodes` (rendered for series)
- **Why Changed**: Achieves exact visual and functional parity with Vega app's lower toolbar as shown in Screenshot 4.
- **Impact & Guidance**: Provides a streamlined, modern media console appearance.

### 5. Episode List Drawer Thumbnail Enrichment
- **Target & Location**: `src/screens/PlayerScreen.js` lines 744-845 (`PlayerEpisodeItem`), lines 6695-6715 (`sortedEpisodes.map`).
- **Root Cause & Trigger**: In User Screenshot 1, only Episode 2 loaded a still image while E1, E3, E4, E5 displayed blank gray rectangles due to missing stills from the primary metadata source.
- **Exact Modification**:
  - Passed `imdbId` into `PlayerEpisodeItem`.
  - Added direct CDN still resolution via Metahub: `https://episodes.metahub.space/${imdbId}/${epSeason}/${epNumber}/w300.jpg`.
  - Chained multi-tiered fallbacks: primary `rawThumb` -> Metahub CDN episode still -> TMDB still -> series backdrop/poster.
- **Why Changed**: Ensures every episode in the drawer displays a vibrant visual banner without gray empty boxes.
- **Impact & Guidance**: Robust loading even for obscure or newly indexed series.

---

## Verification Evidence
1. **ESLint / Static Analysis**: Zero errors (`✖ 0 errors`).
2. **Jest Test Suite**: All 48 test suites passed (`48 passed, 48 total`, `483 passed, 483 total`).
3. **Dedicated Test Suite**: `__tests__/unit/playerVegaLowerButtonsV1271.test.js` (9/9 tests passed).
4. **Version Bump**: `1.2.71` (versionCode `1271`) across `package.json`, `app.json`, and `android/app/build.gradle`.

