# Build Optimization Guide

## Overview

This guide covers techniques to optimize the ADM app's build size, startup time, and runtime performance for production releases.

## Table of Contents

- [Bundle Size Optimization](#bundle-size-optimization)
- [Performance Budgets](#performance-budgets)
- [Build Scripts](#build-scripts)
- [Android Optimization](#android-optimization)
- [iOS Optimization](#ios-optimization)
- [Image Optimization](#image-optimization)
- [Code Splitting](#code-splitting)
- [Monitoring](#monitoring)

## Bundle Size Optimization

### 1. Analyze Current Bundle Size

```bash
# Analyze bundle size and dependencies
npm run analyze:size

# Visualize bundle composition (requires build)
npm run analyze:bundle
```

### 2. Enable Hermes Engine

Hermes is a JavaScript engine optimized for React Native:
- Smaller bundle size
- Faster startup time
- Lower memory usage

**Already enabled** in `android/app/build.gradle`:
```gradle
project.ext.react = [
    enableHermes: true
]
```

For iOS, check `ios/Podfile`:
```ruby
:hermes_enabled => true
```

### 3. Remove Unused Dependencies

```bash
# Check for unused dependencies
npx depcheck

# Remove unused packages
npm uninstall <package-name>
```

### 4. Use Production Builds

Always test with production builds:

```bash
# Android
npm run build:android:local

# iOS
npm run build:ios:local
```

Development builds are 3-5x larger than production builds.

### 5. Deduplicate Dependencies

```bash
# Check for duplicate dependencies
npm run analyze:size

# Deduplicate (npm)
npm dedupe

# Deduplicate (yarn)
yarn dedupe
```

## Performance Budgets

The app has the following performance budgets:

| Metric | Budget | Current | Status |
|--------|--------|---------|--------|
| Total Bundle | 5 MB | TBD | ⚠️ |
| Vendor Code | 3 MB | TBD | ⚠️ |
| App Code | 2 MB | TBD | ⚠️ |
| Single File | 500 KB | TBD | ⚠️ |
| Startup Time | <3s | TBD | ⚠️ |
| Time to Interactive | <5s | TBD | ⚠️ |

Run `npm run analyze:size` to check current metrics.

## Build Scripts

### Available Scripts

```bash
# Production builds (EAS)
npm run build:android          # Build Android APK/AAB via EAS
npm run build:ios              # Build iOS IPA via EAS

# Local builds
npm run build:android:local    # Build Android locally
npm run build:ios:local        # Build iOS locally

# Analysis
npm run analyze:bundle         # Visualize bundle composition
npm run analyze:size           # Analyze bundle size and dependencies

# Optimization
npm run optimize:images        # Analyze and optimize images

# Cleaning
npm run clean                  # Clean all build artifacts
npm run clean:android          # Clean Android build
npm run clean:ios              # Clean iOS build
npm run clean:cache            # Clear Metro cache

# Pre-build checks
npm run prebuild               # Run lint and tests before build
```

### Build Process

1. **Pre-build checks**:
```bash
npm run prebuild
# Runs: lint + tests
```

2. **Build for platform**:
```bash
# Android
npm run build:android

# iOS
npm run build:ios
```

3. **Analyze results**:
```bash
npm run analyze:size
```

## Android Optimization

### 1. ProGuard/R8 Configuration

ProGuard is already configured in `android/app/proguard-rules.pro`:

```proguard
# React Native
-keep class com.facebook.react.** { *; }
-keep class com.facebook.hermes.** { *; }

# Expo modules
-keep class expo.modules.** { *; }

# App-specific rules
-keep class com.adm.** { *; }
```

Enable in `android/app/build.gradle`:

```gradle
buildTypes {
    release {
        minifyEnabled true
        shrinkResources true
        proguardFiles getDefaultProguardFile('proguard-android-optimize.txt'), 'proguard-rules.pro'
    }
}
```

### 2. Enable App Bundle (AAB)

App bundles are smaller than APKs:

```bash
# Build AAB
cd android
./gradlew bundleRelease
```

### 3. Split APKs by ABI

Reduce APK size by splitting by CPU architecture:

```gradle
android {
    splits {
        abi {
            enable true
            reset()
            include "armeabi-v7a", "arm64-v8a", "x86", "x86_64"
            universalApk false
        }
    }
}
```

### 4. Remove Unused Resources

```gradle
android {
    buildTypes {
        release {
            shrinkResources true
        }
    }
}
```

### 5. Optimize Images

Use WebP format for images:

```bash
# Convert PNG to WebP
cwebp input.png -o output.webp -q 80

# Batch convert
find assets -name "*.png" -exec cwebp {} -o {}.webp \;
```

## iOS Optimization

### 1. Enable Bitcode (if needed)

In Xcode:
- Build Settings → Enable Bitcode → Yes

### 2. Optimize Asset Catalog

Use asset catalogs for images:
- Automatic compression
- Device-specific variants
- App thinning

### 3. Strip Debug Symbols

In Xcode:
- Build Settings → Strip Debug Symbols During Copy → Yes (Release)
- Build Settings → Strip Linked Product → Yes (Release)

### 4. Enable Dead Code Stripping

In Xcode:
- Build Settings → Dead Code Stripping → Yes

### 5. Optimize Compilation

In Xcode:
- Build Settings → Optimization Level → Fastest, Smallest [-Os]

## Image Optimization

### 1. Analyze Images

```bash
npm run optimize:images
```

### 2. Compress Images

Use these tools:

**Online:**
- [TinyPNG](https://tinypng.com/) - PNG/JPEG compression
- [Squoosh](https://squoosh.app/) - Advanced image compression

**CLI:**
```bash
# Install tools (macOS)
brew install imagemagick webp pngquant

# Compress PNG
pngquant --quality=65-80 input.png -o output.png

# Convert to WebP
cwebp input.png -o output.webp -q 80

# Resize image
convert input.png -resize 1024x1024 output.png
```

### 3. Use Appropriate Formats

| Format | Use Case | Pros | Cons |
|--------|----------|------|------|
| WebP | Photos, graphics | Best compression | Requires conversion |
| PNG | Icons, transparency | Lossless | Larger size |
| JPEG | Photos | Good compression | No transparency |
| SVG | Icons, logos | Scalable, tiny | Limited support |

### 4. Provide Multiple Densities

```
assets/
  icon.png          # 1x (mdpi)
  icon@2x.png       # 2x (xhdpi)
  icon@3x.png       # 3x (xxhdpi)
```

### 5. Use FastImage

Replace `<Image>` with `<FastImage>` for better caching:

```javascript
import FastImage from 'react-native-fast-image';

<FastImage
  source={{ uri: imageUrl }}
  style={styles.image}
  resizeMode={FastImage.resizeMode.cover}
/>
```

## Code Splitting

### 1. Lazy Load Screens

```javascript
import React, { lazy, Suspense } from 'react';

const PlayerScreen = lazy(() => import('./screens/PlayerScreen'));

const App = () => (
  <Suspense fallback={<LoadingScreen />}>
    <PlayerScreen />
  </Suspense>
);
```

### 2. Dynamic Imports

```javascript
// Load heavy library only when needed
const loadHeavyLibrary = async () => {
  const lib = await import('heavy-library');
  return lib.default;
};
```

### 3. Split by Route

Use React Navigation's lazy loading:

```javascript
const Stack = createStackNavigator();

<Stack.Navigator>
  <Stack.Screen 
    name="Player" 
    getComponent={() => require('./screens/PlayerScreen').default}
  />
</Stack.Navigator>
```

## Monitoring

### 1. Bundle Size Tracking

Track bundle size over time:

```bash
# After each build
npm run analyze:size > bundle-report.txt
git add bundle-report.txt
```

### 2. Performance Monitoring

Use React Native Performance Monitor:

```javascript
// Enable in development
if (__DEV__) {
  require('react-native').PerformanceLogger.startTimespan('AppStartup');
}
```

### 3. Crash Reporting

Integrate crash reporting:
- Sentry
- Firebase Crashlytics
- Bugsnag

### 4. Analytics

Track app performance:
- Firebase Performance Monitoring
- New Relic
- Custom analytics

## Best Practices

### 1. Regular Audits

Run optimization checks regularly:

```bash
# Weekly
npm run analyze:size
npm run optimize:images

# Before each release
npm run prebuild
npm run analyze:bundle
```

### 2. Dependency Management

- Review dependencies before adding
- Prefer smaller alternatives
- Remove unused dependencies
- Keep dependencies updated

### 3. Code Review

Check for:
- Large files (>500 KB)
- Unused imports
- Duplicate code
- Heavy computations in render

### 4. Testing

Test on real devices:
- Low-end Android devices
- Older iOS devices
- Slow network conditions

### 5. Continuous Integration

Add to CI pipeline:

```yaml
# .github/workflows/ci.yml
- name: Check bundle size
  run: npm run analyze:size
  
- name: Fail if bundle too large
  run: |
    SIZE=$(du -k bundle.js | cut -f1)
    if [ $SIZE -gt 5000 ]; then
      echo "Bundle too large: ${SIZE}KB"
      exit 1
    fi
```

## Troubleshooting

### Bundle Size Increased

1. Check what changed:
```bash
git diff HEAD~1 package.json
```

2. Analyze new dependencies:
```bash
npm run analyze:size
```

3. Consider alternatives or remove if not critical

### Build Fails

1. Clean build artifacts:
```bash
npm run clean
```

2. Reinstall dependencies:
```bash
rm -rf node_modules
npm install
```

3. Check ProGuard rules (Android):
```bash
# View ProGuard output
cat android/app/build/outputs/mapping/release/mapping.txt
```

### App Crashes in Release

1. Check ProGuard rules - may be stripping needed code
2. Test with ProGuard disabled temporarily
3. Add keep rules for affected classes

## Resources

- [React Native Performance](https://reactnative.dev/docs/performance)
- [Hermes Engine](https://hermesengine.dev/)
- [Android App Bundle](https://developer.android.com/guide/app-bundle)
- [iOS App Thinning](https://developer.apple.com/documentation/xcode/reducing-your-app-s-size)
- [WebP Image Format](https://developers.google.com/speed/webp)

## Checklist

Before releasing:

- [ ] Run `npm run analyze:size`
- [ ] Check bundle size is within budget
- [ ] Optimize large images
- [ ] Remove unused dependencies
- [ ] Test on low-end devices
- [ ] Verify ProGuard/R8 configuration
- [ ] Test release build thoroughly
- [ ] Monitor crash reports
- [ ] Track performance metrics

## Support

For optimization questions:
1. Check this guide
2. Run analysis scripts
3. Review React Native performance docs
4. Ask in team chat

Happy optimizing! 🚀
