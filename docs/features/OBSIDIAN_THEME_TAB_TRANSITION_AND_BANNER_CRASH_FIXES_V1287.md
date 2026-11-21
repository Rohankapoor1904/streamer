# Obsidian Theme, Tab Transition & Banner Crash Fixes (v1.2.87 — Build 1287)

## 1. Problem Statement & User Feedback

1. **Tab Switch Transition / White Flash**:
   When switching between bottom tabs (`Discover`, `Downloads`, `Library`, `Addons`, `Settings`), a white screen or white background flash flickered between transitions.
2. **Theme Refactoring**:
   The dark theme had aggressive lavender/purple tinting (`#0D0B14`, `#181428`, `#221D38`) and purple text tokens (`textSecondary: '#C4B5FD'`, `textTertiary: '#8B84A6'`). Normal descriptions, metadata, and controls looked washed-out and had chromatic color fatigue rather than a modern, ultra-premium streaming appearance.
3. **Banner Tap Crash**:
   Tapping the banner of a movie or series in the app crashed the screen into the React ErrorBoundary recovery page.

---

## 2. Root Cause Analysis

### Issue 1: Tab Switch White Flash
- In `src/navigation/AppNavigator.js`, `Tab.Navigator` had `animation: 'fade'` configured.
- Cross-fading tab screens drops the opacity of the active screen towards 0 before rendering the next tab.
- The root `<NavigationContainer>` was not supplied with an explicit `theme` prop, causing React Navigation to default to `DefaultTheme` with `{ background: 'rgb(242, 242, 242)' }` (white/light grey).
- Furthermore, `Tab.Navigator` did not specify `sceneContainerStyle={{ backgroundColor: theme.colors.background }}`.
- Consequently, during tab cross-fades, the light root window canvas was briefly exposed, causing a white flash.

### Issue 2: Theme Tinting & Visual Fatigue
- `src/styles/theme.js` had all background surfaces tinted with iris/violet shades (`#0D0B14`, `#131020`, `#181428`, `#221D38`).
- Secondary text was set to `#C4B5FD` (light purple), which compromised contrast against dark surfaces and caused purple cast on all subtitles, metadata badges, episode descriptions, and settings items.
- Modern streaming standards (Apple TV+, HBO Max, Netflix, Stremio) require neutral obsidian slate `#07090E` backgrounds and neutral `#F8FAFC` / `#94A3B8` / `#64748B` slate typography with isolated studio accents.

### Issue 3: Banner Tap Crash
- In `src/screens/MovieDetailsScreen.js`:
  - Line 793 evaluated `{releaseStatus.label.toUpperCase()}` without safe null/undefined handling. When `releaseStatus.label` was empty or undefined, calling `.toUpperCase()` threw an unhandled `TypeError: Cannot read properties of undefined (reading 'toUpperCase')`, which immediately triggered the React `ErrorBoundary` crash page.
  - In `MovieDetailsScreen.js`, `styles.bannerPlayBtn` had `position: 'absolute', top: 0, left: 0, right: 0, bottom: 0`, which hijacked every tap across the entire 380px backdrop to mount `<WebView>` with YouTube embed. If YouTube blocked the embed or the WebView encountered a network/rendering error, it threw unhandled errors because `<WebView>` lacked `onError`, `renderError`, and `onHttpError` fallbacks.
  - In `src/screens/DiscoverScreen.js`, the Hero Banner at the top lacked a dedicated tap target to navigate to `MovieDetails` when tapping the backdrop or poster.

---

## 3. Engineering Implementation

### 3.1 Tab Transition & Canvas Fix (`src/navigation/AppNavigator.js`)
- Wrapped `NavigationContainer` in `<ThemedAppContainer>` supplying `theme={navTheme}` where `navTheme.colors.background` is set to `theme.colors.background` (`#07090E`).
- Configured `sceneContainerStyle={{ backgroundColor: theme.colors.background }}` on `Tab.Navigator`.
- Changed tab animation to `animation: 'none'` (instant native tab switching as standard in Netflix, Prime, Stremio, and Apple TV+).
- Set `contentStyle: { backgroundColor: theme.colors.background }` on `RootStack.Navigator`.

### 3.2 Obsidian Cinema Theme Refactoring (`src/styles/theme.js`)
- **Background**:
  - Dark: Deep neutral obsidian `#07090E` (clean optical black without purple cast).
  - Background Alt: `#0B0F17`.
  - Gradient: `['#07090E', '#0B0F17', '#101522']`.
- **Surfaces**:
  - `surface`: `#0F1420` (balanced dark slate).
  - `surfaceElevated`: `#161D2D`.
  - `surfaceHighlight`: `#1E2638`.
  - `glassBackground`: `rgba(15, 20, 32, 0.82)`.
  - `glassBorder`: `rgba(255, 255, 255, 0.08)`.
- **Typography**:
  - `text`: `#F8FAFC` (Slate 50, crisp optical white).
  - `textSecondary`: `#94A3B8` (Slate 400, neutral silver, no lavender tint).
  - `textTertiary`: `#64748B` (Slate 500, clean metadata).
- **Accents**:
  - Refined all 6 accent palettes: Amber (Cinema Gold), Violet (Electric Violet), Sapphire, Cyan, Emerald, Crimson.
  - Updated default accent to Cinema Amber (`#F59E0B`, `#D97706`).

### 3.3 Banner Tap Crash Protections & Tap Target Scope (`MovieDetailsScreen.js` & `DiscoverScreen.js`)
- In `src/screens/MovieDetailsScreen.js`:
  - Guarded `releaseStatus.label` with `String(releaseStatus?.label || 'UPCOMING').toUpperCase()`.
  - Scoped the trailer play button to `bannerPlayContainer` (`pointerEvents="box-none"`) and wrapped only the central play circle (`width: 62, height: 62`) in `TouchableOpacity`, preventing whole-screen tap hijacking.
  - Added full error handling to `<WebView>` (`onError`, `onHttpError`, `renderError={() => null}`) with graceful auto-close fallback.
  - Guarded `Array.isArray(meta.cast)` and `Array.isArray(meta.writer)` / `Array.isArray(meta.director)` to prevent `.slice` or `.map` crashes from non-array scraped data.
- In `src/screens/DiscoverScreen.js`:
  - Added a dedicated tap target for the Hero Banner so tapping anywhere on the banner backdrop or image safely calls `handleItemPress(featuredItem, activeTab)`.
  - Added `if (!item) return;` guard to `handleItemPress`.

---

## 4. Verification & Testing

- **Unit Tests**:
  - Added `__tests__/unit/tabTransitionThemeAndBannerCrashFixes.test.js` covering theme tokens, safe release status handling, banner tap safety, and AppNavigator transition settings.
  - Executed all 58 test suites (561 tests passed, 0 failures).
- **Type Checking**:
  - `npm run type-check` (`tsc --noEmit`) completed with 0 errors.
- **Release Build**:
  - Version bumped to `v1.2.87` (versionCode `1287`).
  - Gradle `assembleRelease` completed successfully in 3m 23s:
    - `app-arm64-v8a-release.apk` (71.6 MB)
    - `app-armeabi-v7a-release.apk` (76.8 MB)
    - `app-universal-release.apk` (228 MB)
