# Player Bug Fixes: Timeline Scrubber Glitch & Startup Audio/Animation Desync

## Problem Statement & User Trigger
**User Report:**
> "player k timestamp ko move karte h tab ye box shoe hota h fix it and player k starting k aniation show hota rahta h background voice start ho zati h isse bhi fix karo ...."

Two critical visual and playback bugs were identified:
1. **Vertical Box Appearance on Timestamp Drag**: When dragging or scrubbing the player's timestamp timeline, a tall vertical capsule with a purple border (`rgba(139, 92, 246, 0.55)`) appeared stretching across the video and cutting through the top header.
2. **Startup Loading Animation Desync with Audio**: When starting or resuming playback, the background voice/audio from the video began playing through speakers while the full-screen loading title animation (`styles.stremioLoaderContainer`) stubbornly remained stuck on screen for 3 to 5 seconds.

---

## Root Cause Analysis

### Bug 1: Distorted Vertical Box on Timestamp Scrub
- **Location**: `src/screens/PlayerScreen.js` (lines 4930-4938 and 6331-6356).
- **Mechanism**:
  - Inside `styles.progressDot` (an 18x18 pixel circular dot), there was a nested child `<View style={styles.scrubTimeBubble}>` containing `<Text style={styles.scrubTimeBubbleText}>{formatTime(dragPreviewTime)} / ${formatTime(duration)}</Text>`.
  - On React Native Android (Yoga layout engine), child views inside a parent of fixed dimensions (`width: 18, height: 18`) are measured within the parent's width constraints unless explicit dimensions are declared.
  - With `paddingHorizontal: 12`, available text width collapsed to negative/near-zero pixels.
  - Every character of the 21-character string (`02:13:41 / 02:37:01`) wrapped onto its own line vertically, generating a 315px tall, 25px wide vertical purple-bordered capsule right above the slider dot.
  - Furthermore, the preview time was already prominently displayed on the bottom-left timestamp (`styles.timeTextDragging`).
- **Fix Applied**:
  - Removed the broken nested `scrubTimeBubble` `<View>` from `progressDot`.
  - Removed unused `scrubTimeBubble` and `scrubTimeBubbleText` style definitions.
  - Scrubber dot now renders smoothly with zero unwanted boxes, and the left timestamp continues to cleanly show real-time drag preview time.

### Bug 2: Startup Loading Animation Staying Active While Audio Plays
- **Location**: `src/screens/PlayerScreen.js` (lines 123, 2364-2445, 2576-2595, 2680-2695, and 4945).
- **Mechanism**:
  - `MIN_OVERLAY_DISPLAY_MS` was artificially hardcoded to `2800ms` as an "intro showcase window".
  - Even after VLC began decoding frames and outputting audio (`onVlcPlaying`), `dismissInitialOverlay()` checked `remaining = MIN_OVERLAY_DISPLAY_MS - elapsed` and scheduled a deferred `setTimeout` of up to 2.8 seconds.
  - Additionally, `hasLandedAtResumeTarget()` required `progressTicksRef.current >= 8` (taking an additional ~2 seconds) before allowing dismissal.
  - Once dismissal finally triggered, an unnecessary 160ms delay + 480ms fade + 1100ms unmount timeout held the loading screen.
  - Consequently, the user heard characters speaking and sound effects for 3 to 5 seconds while staring at a dark loading screen.
- **Fix Applied**:
  - Reduced `MIN_OVERLAY_DISPLAY_MS` to `0ms`.
  - Upgraded `onVlcPlaying` to call `dismissInitialOverlay()` immediately when media starts presenting.
  - Upgraded `onVlcProgress` to trigger dismissal immediately on the very first progress tick (`progressTicksRef.current >= 1` or `ct > 0`).
  - Streamlined `dismissInitialOverlay()` with an instant 200ms native driver fade and immediate `pointerEvents="none"`, synchronizing visual frame presentation with audio output with zero delay.

---

## Verification Evidence
- **TypeScript Type Check**: `npm run type-check` — 0 errors.
- **Jest Test Suite**: 36/36 test suites passed, 373/373 unit tests passed (0 failures).
- **Release APK Packaging**: `gradlew assembleRelease` completed successfully in 5m 16s.
  - `app-arm64-v8a-release.apk` (70.4 MB / 67.16 MB uploaded, Asset ID: `674872810`)
  - `app-armeabi-v7a-release.apk` (75.6 MB / 72.13 MB uploaded, Asset ID: `674873007`)
  - `app-universal-release.apk` (226.8 MB / 216.27 MB uploaded, Asset ID: `674873896`)
- **GitHub Release Published**: Tag `v1.2.50` (Release ID: `423357784`) on `Rohankapoor1904/streamer-releases`.
- **Streamer-releases README.md**: Synchronized automatically with `v1.2.50` download links and changelog.
