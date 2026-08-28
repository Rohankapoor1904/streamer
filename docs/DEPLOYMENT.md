# Deployment Guide

## Prerequisites

- EAS CLI installed: `npm install -g eas-cli`
- Expo account with EAS access
- Apple Developer account (for iOS)
- Google Play Developer account (for Android)
- Code signing certificates configured

## Environment Setup

### 1. Configure EAS

```bash
# Login to Expo
eas login

# Initialize EAS in your project
eas build:configure
```

### 2. Set Environment Variables

Create `.env.production`:
```bash
DEBRID_PROVIDER=realdebrid
GATEWAY_HOST=production-gateway.example.com:3045
CINEMETA_API_URL=https://v3-cinemeta.strem.io
DEBUG_MODE=false
LOG_LEVEL=error
ENABLE_ANALYTICS=true
ENABLE_CRASH_REPORTING=true
```

## Android Deployment

### 1. Generate Keystore

```bash
keytool -genkeypair -v -storetype PKCS12 \
  -keystore adm-release.keystore \
  -alias adm-key \
  -keyalg RSA \
  -keysize 2048 \
  -validity 10000
```

**Save the keystore password and alias password securely!**

### 2. Configure EAS Build

Update `eas.json`:
```json
{
  "build": {
    "production": {
      "android": {
        "buildType": "app-bundle",
        "gradleCommand": ":app:bundleRelease"
      }
    }
  }
}
```

### 3. Build Release AAB

```bash
# Build Android App Bundle
eas build --platform android --profile production

# Or build APK for testing
eas build --platform android --profile production --type apk
```

### 4. Upload to Google Play Console

1. Go to [Google Play Console](https://play.google.com/console)
2. Select your app
3. Navigate to "Release" → "Production"
4. Click "Create new release"
5. Upload the AAB file
6. Fill in release notes
7. Review and roll out

### 5. ProGuard Configuration

The app includes ProGuard rules in `android/app/proguard-rules.pro`.

To enable ProGuard in release builds, ensure `app.json` has:
```json
{
  "expo": {
    "plugins": [
      [
        "expo-build-properties",
        {
          "android": {
            "enableMinifyInReleaseBuilds": true,
            "enableShrinkResourcesInReleaseBuilds": true
          }
        }
      ]
    ]
  }
}
```

## iOS Deployment

### 1. Configure Code Signing

1. Create App ID in Apple Developer Portal
2. Create Distribution Certificate
3. Create Distribution Provisioning Profile
4. Download and install certificates

### 2. Configure EAS Build

Update `eas.json`:
```json
{
  "build": {
    "production": {
      "ios": {
        "buildConfiguration": "Release",
        "scheme": "ADM"
      }
    }
  }
}
```

### 3. Build Release IPA

```bash
# Build iOS app
eas build --platform ios --profile production
```

### 4. Upload to App Store Connect

#### Option A: Automatic (via EAS Submit)
```bash
eas submit --platform ios --latest
```

#### Option B: Manual
1. Download IPA from EAS build
2. Open Transporter app
3. Drag and drop IPA file
4. Wait for upload to complete

### 5. Submit for Review

1. Go to [App Store Connect](https://appstoreconnect.apple.com)
2. Select your app
3. Navigate to "App Store" tab
4. Fill in app information:
   - Screenshots
   - Description
   - Keywords
   - Support URL
   - Privacy Policy URL
5. Select build
6. Submit for review

## Version Management

### Semantic Versioning

Follow semantic versioning: `MAJOR.MINOR.PATCH`

- **MAJOR**: Breaking changes
- **MINOR**: New features (backward compatible)
- **PATCH**: Bug fixes

### Update Version

1. Update `package.json`:
```json
{
  "version": "1.2.0"
}
```

2. Update `app.json`:
```json
{
  "expo": {
    "version": "1.2.0",
    "android": {
      "versionCode": 3
    },
    "ios": {
      "buildNumber": "1.2.0"
    }
  }
}
```

3. Create git tag:
```bash
git tag -a v1.2.0 -m "Release version 1.2.0"
git push origin v1.2.0
```

## CI/CD Automation

### GitHub Actions

The project includes CI/CD workflows:

- `.github/workflows/ci.yml` - Runs on every PR
- `.github/workflows/release.yml` - Runs on version tags

### Required Secrets

Configure in GitHub Settings → Secrets:

```
EXPO_TOKEN=<your_expo_token>
GOOGLE_PLAY_SERVICE_ACCOUNT=<service_account_json>
APPLE_ID=<your_apple_id>
APPLE_APP_SPECIFIC_PASSWORD=<app_specific_password>
SNYK_TOKEN=<snyk_api_token>
```

### Automated Release Process

1. Update version in `package.json` and `app.json`
2. Commit changes
3. Create and push tag:
```bash
git tag v1.2.0
git push origin v1.2.0
```
4. GitHub Actions automatically:
   - Creates GitHub release
   - Builds Android AAB
   - Builds iOS IPA
   - Uploads to stores (if configured)

## Testing Before Release

### 1. Internal Testing

```bash
# Build for internal testing
eas build --platform android --profile preview
eas build --platform ios --profile preview
```

### 2. TestFlight (iOS)

```bash
# Submit to TestFlight
eas submit --platform ios --latest
```

Invite testers in App Store Connect → TestFlight

### 3. Internal Testing Track (Android)

Upload AAB to Google Play Console → Internal Testing track

### 4. Beta Testing

- iOS: Use TestFlight external testing
- Android: Use Google Play Beta track

## Release Checklist

### Pre-Release

- [ ] All tests passing
- [ ] No linting errors
- [ ] Security audit clean
- [ ] Version numbers updated
- [ ] Changelog updated
- [ ] Release notes prepared
- [ ] Screenshots updated
- [ ] Privacy policy reviewed
- [ ] Terms of service reviewed

### Build

- [ ] Production environment variables set
- [ ] ProGuard enabled (Android)
- [ ] Code signing configured
- [ ] Build successful
- [ ] APK/IPA tested on physical devices

### Store Submission

- [ ] App metadata complete
- [ ] Screenshots uploaded
- [ ] Description accurate
- [ ] Keywords optimized
- [ ] Support URL working
- [ ] Privacy policy URL working
- [ ] Age rating appropriate
- [ ] Content rating complete

### Post-Release

- [ ] Monitor crash reports
- [ ] Check user reviews
- [ ] Monitor analytics
- [ ] Respond to user feedback
- [ ] Plan next release

## Rollback Procedure

### Android

1. Go to Google Play Console
2. Navigate to "Release" → "Production"
3. Click "Manage" on current release
4. Select "Halt rollout" or "Roll back"

### iOS

1. Go to App Store Connect
2. Select your app
3. Navigate to "App Store" tab
4. Remove current version from sale
5. Submit previous version

## Monitoring

### Crash Reporting

Configure Sentry or similar:

```bash
npm install @sentry/react-native
```

Update `App.js`:
```javascript
import * as Sentry from '@sentry/react-native';

Sentry.init({
  dsn: 'your-sentry-dsn',
  environment: __DEV__ ? 'development' : 'production',
});
```

### Analytics

Configure analytics service:

```bash
npm install @react-native-firebase/analytics
```

### Performance Monitoring

- Monitor app startup time
- Track API response times
- Monitor memory usage
- Track crash-free rate

## Troubleshooting

### Build Failures

**Android:**
```bash
# Clean build
cd android && ./gradlew clean && cd ..

# Clear cache
rm -rf android/app/build
rm -rf android/.gradle
```

**iOS:**
```bash
# Clean build
cd ios && xcodebuild clean && cd ..

# Clear derived data
rm -rf ~/Library/Developer/Xcode/DerivedData
```

### Code Signing Issues

**iOS:**
- Verify certificates are valid
- Check provisioning profile matches bundle ID
- Ensure capabilities are configured

**Android:**
- Verify keystore password
- Check alias name
- Ensure keystore file is accessible

### Upload Failures

- Check file size limits
- Verify internet connection
- Ensure credentials are correct
- Check API quotas

## Support

For deployment issues:
- Check [Expo documentation](https://docs.expo.dev)
- Review [EAS Build docs](https://docs.expo.dev/build/introduction/)
- Contact Expo support
- Check GitHub issues

## Additional Resources

- [Expo EAS Build](https://docs.expo.dev/build/introduction/)
- [Google Play Console Help](https://support.google.com/googleplay/android-developer)
- [App Store Connect Help](https://developer.apple.com/help/app-store-connect/)
- [React Native Deployment](https://reactnative.dev/docs/signed-apk-android)
