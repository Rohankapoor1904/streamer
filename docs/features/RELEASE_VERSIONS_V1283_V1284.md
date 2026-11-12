# Release Notes: v1.2.83 & v1.2.84

## Overview
- **v1.2.83 (Build 1283)**: Release version bump following v1.2.82 theme overhaul and rounded HUD fixes.
- **v1.2.84 (Build 1284)**: Consecutive production release build following design refinements and bundle stabilization.

---

## 1. Version Bump Specifications
All three version authority files were synchronized:
1. `package.json`: `"version": "1.2.84"`
2. `app.json`: `"version": "1.2.84"`, `"versionCode": 1284`
3. `android/app/build.gradle`: `versionCode 1284`, `versionName "1.2.84"`

---

## 2. Build Verification & Metrics
- **Runtime Environment**: Temurin-17.0.18+8 (OpenJDK 17), Android SDK Build-Tools 35.0.0
- **Metro Bundler**: 1127 modules bundled cleanly in 39s (v1.2.83) and 79s (v1.2.84). Bundle size: 3144.67 KB.
- **Gradle Tasks**: 606 actionable tasks (47 executed, 557 up-to-date)
- **APK Verification**:
  - `app-arm64-v8a-release.apk`: 67.27 MB (Optimized for modern Android devices)
  - `app-armeabi-v7a-release.apk`: 72.23 MB
  - `app-x86_64-release.apk`: 70.44 MB
  - `app-x86-release.apk`: 63.99 MB
  - `app-universal-release.apk`: 216.38 MB
- **Automated Test Suite**: 55 passed, 55 total suites (535/535 tests passing).
