# Vega-Parity Classic 10s Forward & Rewind Effect (v1.2.69)

## 1. Exact Target & Location
- **Primary Source File**: [`src/screens/PlayerScreen.js`](file:///d:/streamer/adm/src/screens/PlayerScreen.js)
  - Lines ~1380–1395: Replaced multi-chevron animations with dynamic `seekBurst` burst accumulator state and `doubleTapDeltaScale`.
  - Lines ~2000–2005: Added `seekBurstTimerRef` cleanup on unmount.
  - Lines ~3325–3400: Upgraded `triggerRewindBtnPress` and `triggerForwardBtnPress` with Vega-parity spring rotation (`-32deg` / `+32deg`), scale squash (`0.80`), and dynamic burst accumulator badge.
  - Lines ~3570–3630: Refactored `handleVideoTap` for clean Vega-parity spring punch and cumulative double-tap tracking.
  - Lines ~4860–4930: Replaced old boxed 3-chevron arc with full-bleed curved acoustic disc (`classicRippleContainer`, `classicRippleArc`, `classicRippleContent`, `fast-rewind` / `fast-forward`, `classicRippleText`).
  - Lines ~5200–5280: Added `classicSeekBurstBadge` floating above the center 10s buttons, bumped icon size to 40px, and updated rotation interpolation to `['-32deg', '0deg', '32deg']`.
  - Lines ~6675–6745: Styles replacement for `classicRippleContainer`, `classicRippleArc`, `classicRippleArcLeft`, `classicRippleArcRight`, `classicRippleContent`, `classicRippleContentLeft`, `classicRippleContentRight`, `classicRippleText`, `classicSeekBurstBadge`, `classicSeekBurstText`.
- **Test Suite**: [`__tests__/unit/playerClassicSeekEffect.test.js`](file:///d:/streamer/adm/__tests__/unit/playerClassicSeekEffect.test.js)
- **Manifests**: [`package.json`](file:///d:/streamer/adm/package.json), [`app.json`](file:///d:/streamer/adm/app.json), [`android/app/build.gradle`](file:///d:/streamer/adm/android/app/build.gradle)

---

## 2. Root Cause & Trigger
- **Problem Statement / Trigger**:
  - The previous 10-second forward and rewind visual feedback in ADM felt cluttered and dated:
    - **Double-Tap Seek**: Rendered a rigid rectangular box arc (`175px × 220px`) with hard blue borders, 3 staggered chevrons (`<<<` or `>>>`), a separate pill badge, and uppercase "Rewind" / "Forward" labels that obstructed the video.
    - **Controls 10s Seek Buttons**: Static press with basic rotation, lacking dynamic feedback when tapped rapidly.
  - The user requested:
    > "forward and previous 10 sec k effect ko bhi claasic banao"
  - In Vega App (`vega-repo/src/components/media-console/components/Gestures.tsx` and `SeekButton.tsx`), seeking uses an iconic, minimal acoustic wave disc and spring physics with dynamic burst badges.

---

## 3. Exact Modification (What Changed)

### A. Classic Acoustic Disc Double-Tap Ripple (Vega-Parity)
| Component | Old Implementation | Classic Vega-Parity (New) |
|---|---|---|
| **Backdrop Geometry** | Rigid box arc (`width: 175, height: 220`) with hard border | Symmetrical full-bleed elliptical disc (`width: '90%', height: '140%', top: '-20%', borderRadius: 9999`) |
| **Edge Alignment** | Clamped at screen edge | Sits naturally along boundary (`left: '-48%'` for rewind, `right: '-48%'` for forward) |
| **Opacity & Scale** | Harsh box shadow & border | Subtle, cinematic dark scrim (`opacity: 0.32`), smooth scale expansion (`0.90 -> 1.0`) |
| **Content Hierarchy** | 3 chevrons + Pill + "Rewind"/"Forward" sublabel | Clean vector double-arrows (`fast-rewind` / `fast-forward`, 26px) + bold tabular-nums (`-10s`, `-20s` / `+10s`, `+20s`) |
| **Spring Physics** | Rigid stagger timing loops | Single spring scale punch (`1.28 -> 1.0` with `friction: 4, tension: 180`) |

### B. Controls 10s Button Press Dynamic Burst Badge
- Added `seekBurst` state to center controls:
  - Tapping Rewind (`replay-10`) or Forward (`forward-10`) pops up a sleek floating badge above the button displaying active burst progress: `"-10s"`, `"-20s"`, `"-30s"` / `"+10s"`, `"+20s"`, `"+30s"`.
  - Spring scale punch on the badge (`1.25 -> 1.0`).
  - Button rotation kick expanded to `32deg` (Vega parity: `-32deg` for rewind, `+32deg` for forward) with `tension: 190, friction: 3.8`.
  - Tactile vibration pulse (`15ms`) on each press.
  - Automatically fades out cleanly over 200ms after 750ms of idle.

---

## 4. Why It Was Changed (Rationale & Mechanism)
1. **Unobtrusive Media Consumption**: Full-bleed curved acoustic discs match standard streaming industry UX (YouTube, Netflix, Vega, MX Player), eliminating visual clutter while giving immediate feedback on seek direction and duration.
2. **Dynamic Press Confirmation**: Rapid sequential taps on the 10s button now report accumulated seek time directly at the point of interaction, preventing users from second-guessing how far they have skipped.
3. **Performance Optimization**: Removed 6 redundant animation timers (`chevronLeft1Anim`..`chevronRight3Anim`), saving Hermes memory allocations on every double-tap.

---

## 5. Verification Evidence
- **TypeScript**: `npm run type-check` (`tsc --noEmit`) ➡️ **0 errors**.
- **ESLint**: `npx eslint src/screens/PlayerScreen.js --quiet` ➡️ **0 errors**.
- **Unit Test Suite**:
  - `npx jest __tests__/unit/playerClassicSeekEffect.test.js` ➡️ **4/4 passed**.
  - Full test suite: **46/46 passed, 466/466 tests passed (100% pass rate)**.
- **Version Increment**: Bapped to `v1.2.69` (`versionCode: 1269`).

