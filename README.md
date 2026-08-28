# ADM Streaming App

A React Native streaming application for movies and TV shows with torrent support, Stremio addon integration, and debrid service compatibility.

## Features

- 🎬 Stream movies and TV shows from multiple sources
- 🔍 Search and discover content via Stremio Cinemeta API
- 🧲 Torrent streaming with embedded gateway
- ⚡ Debrid service integration (Real-Debrid, AllDebrid, Premiumize)
- 📥 Download management with pause/resume
- 🎮 Advanced video player with controls
- 🔐 Secure encrypted storage for API keys
- 🌐 Multiple Stremio addon support

## Prerequisites

- Node.js 18+ and npm/yarn
- React Native development environment
- Expo CLI (`npm install -g expo-cli`)
- For iOS: Xcode 14+
- For Android: Android Studio with SDK 33+

## Installation

1. Clone the repository:
```bash
git clone <repository-url>
cd adm
```

2. Install dependencies:
```bash
npm install
```

3. Set up environment variables:
```bash
cp .env.example .env
# Edit .env with your API keys and configuration
```

4. Install iOS pods (iOS only):
```bash
cd ios && pod install && cd ..
```

## Running the App

### Development Mode

```bash
# Start Expo dev server
npm start

# Run on Android
npm run android

# Run on iOS
npm run ios

# Run on web
npm run web
```

### Production Build

```bash
# Android (EAS)
eas build --platform android --profile production

# iOS (EAS)
eas build --platform ios --profile production

# Local builds
npm run build:android:local
npm run build:ios:local
```

### Build Optimization

Optimize your production builds for size and performance:

```bash
# Analyze bundle size
npm run analyze:size

# Optimize images
npm run optimize:images

# Clean build artifacts
npm run clean
```

See [Build Optimization Guide](docs/BUILD_OPTIMIZATION.md) for detailed optimization techniques.

## Configuration

### Debrid Services

1. Sign up for a debrid service:
   - [Real-Debrid](https://real-debrid.com)
   - [AllDebrid](https://alldebrid.com)
   - [Premiumize](https://premiumize.me)

2. Get your API key from the service dashboard

3. Add the API key in the app Settings screen or in `.env` file

### Torrent Gateway

The app includes an embedded torrent gateway that runs locally. For remote gateway:

1. Set `GATEWAY_HOST` in `.env` to your remote gateway IP:PORT
2. Ensure the gateway is accessible from your device
3. Configure firewall rules if needed

### Adding Custom Addons

1. Go to Settings → Addons
2. Tap "Add Addon"
3. Enter the manifest URL (e.g., `https://addon.example.com/manifest.json`)
4. The addon will be validated and added to your list

## Testing

```bash
# Run all tests
npm test

# Run tests in watch mode
npm run test:watch

# Generate coverage report
npm run test:coverage
```

## Linting

```bash
# Check for linting errors
npm run lint

# Auto-fix linting errors
npm run lint:fix
```

## TypeScript (Optional)

The app is written in JavaScript but includes TypeScript configuration for gradual migration:

```bash
# Install TypeScript (optional)
npm install --save-dev typescript @types/react @types/react-native

# Type check JavaScript files
npm run type-check

# Type check in watch mode
npm run type-check:watch
```

See [TypeScript Migration Guide](docs/TYPESCRIPT_MIGRATION.md) for details on gradual migration.

## Project Structure

```
adm/
├── src/
│   ├── components/      # Reusable UI components
│   ├── context/         # React Context providers
│   ├── navigation/      # Navigation configuration
│   ├── screens/         # App screens
│   ├── styles/          # Theme and styles
│   └── utils/           # Utility functions
├── android/             # Android native code
├── ios/                 # iOS native code
├── __tests__/           # Test files
├── docs/                # Documentation
└── assets/              # Images, fonts, etc.
```

## Security

- API keys are encrypted using expo-crypto before storage
- HTTPS-only connections (except localhost)
- URL validation to prevent SSRF attacks
- Network security config for Android
- Certificate pinning support for critical APIs (see [Certificate Pinning Guide](docs/CERTIFICATE_PINNING.md))
- Sensitive data sanitized from logs

### Setting Up Certificate Pinning

For production deployments, configure certificate pinning to prevent MITM attacks:

1. Get certificate pins for your critical domains:
```bash
# Linux/macOS
./scripts/get-cert-pin.sh real-debrid.com

# Windows
.\scripts\get-cert-pin.ps1 real-debrid.com
```

2. Add pins to `android/app/src/main/res/xml/network_security_config.xml`

3. See [docs/CERTIFICATE_PINNING.md](docs/CERTIFICATE_PINNING.md) for detailed instructions

## Troubleshooting

### App crashes on startup
- Clear app data and cache
- Reinstall the app
- Check logs: `npx react-native log-android` or `npx react-native log-ios`

### Streams not loading
- Check internet connection
- Verify debrid API key is correct
- Ensure gateway is running (check Settings → Gateway)
- Try different addons

### Downloads failing
- Check storage permissions
- Verify sufficient storage space
- Check gateway connectivity
- Review download logs in app

### Build errors
- Clean build: `cd android && ./gradlew clean` or `cd ios && xcodebuild clean`
- Delete node_modules and reinstall: `rm -rf node_modules && npm install`
- Clear Metro cache: `npx react-native start --reset-cache`

## Contributing

1. Fork the repository
2. Create a feature branch (`git checkout -b feature/amazing-feature`)
3. Commit your changes (`git commit -m 'Add amazing feature'`)
4. Push to the branch (`git push origin feature/amazing-feature`)
5. Open a Pull Request

## License

This project is licensed under the MIT License - see the LICENSE file for details.

## Acknowledgments

- [Stremio](https://www.stremio.com/) for the addon ecosystem
- [Torrentio](https://torrentio.strem.fun/) for torrent streaming
- [Expo](https://expo.dev/) for the development framework
- All addon developers and contributors

## Support

For issues and questions:
- Open an issue on GitHub
- Check the [documentation](./docs/)
- Join our community Discord (link)

## Changelog

See [CHANGELOG.md](./CHANGELOG.md) for version history and updates.
