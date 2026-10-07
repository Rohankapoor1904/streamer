<div align="center">

  <a href="https://github.com/Rohankapoor1904/streamer">
    <img src="https://capsule-render.vercel.app/api?type=waving&color=gradient&customColorList=24,28,34&height=220&section=header&text=🎬%20ADM%20Streamer&fontSize=42&fontColor=ffffff&animation=fadeIn&fontAlignY=38" alt="ADM Streamer Banner" width="100%"/>
  </a>

  <p align="center">
    <b>High-Performance Media Streaming, Embedded BitTorrent Gateway & Debrid Client for Android & iOS</b>
  </p>

  <p align="center">
    <a href="https://github.com/Rohankapoor1904/streamer-releases/releases/latest">
      <img src="https://img.shields.io/github/v/release/Rohankapoor1904/streamer-releases?color=6366f1&label=LATEST%20RELEASE&style=for-the-badge" alt="Latest Release" />
    </a>
    <img src="https://img.shields.io/badge/Platform-Android%20%7C%20iOS-3DDC84?style=for-the-badge&logo=android&logoColor=white" alt="Platform" />
    <img src="https://img.shields.io/badge/Expo%20SDK-54-000000?style=for-the-badge&logo=expo&logoColor=white" alt="Expo SDK 54" />
    <img src="https://img.shields.io/badge/Engine-Node.js%20Mobile-339933?style=for-the-badge&logo=nodedotjs&logoColor=white" alt="Node.js Mobile" />
    <img src="https://img.shields.io/badge/License-MIT-blue?style=for-the-badge" alt="License MIT" />
  </p>

  <p align="center">
    <a href="#-features">Key Features</a> •
    <a href="#-architecture">Architecture</a> •
    <a href="#-quick-start">Quick Start</a> •
    <a href="#-debrid--addon-configuration">Addon Setup</a> •
    <a href="#-building--releases">Build Guide</a> •
    <a href="#-security">Security</a>
  </p>

</div>

---

## 📖 Overview

**ADM Streamer** is an all-in-one entertainment streaming application built with **React Native** and **Expo SDK 54**. It features an **embedded on-device Node.js BitTorrent gateway**, seamless **Stremio Addon ecosystem** integration, multi-provider **Debrid cloud resolution** (Real-Debrid, AllDebrid, Premiumize), native **VLC media playback**, and a background download manager.

Engineered with Android 15 compatibility in mind, ADM Streamer incorporates native 16KB page-aligned JNI libraries and isolated process memory boundaries.

---

## ✨ Features

- 🎬 **Unified Catalog Discovery:** Instant browsing of trending, popular, and top-rated movies and TV series powered by the Stremio Cinemeta catalog.
- 🧲 **Embedded BitTorrent Gateway:** On-device `nodejs-mobile` runtime runs `torrent-streamer.js`, streaming torrents directly to local HTTP streams without needing remote servers.
- ⚡ **Multi-Debrid Integration:** Native support for **Real-Debrid**, **AllDebrid**, and **Premiumize** APIs to resolve torrent streams into high-speed direct CDN links.
- 🧩 **Stremio Addon Protocol:** Compatible with community Stremio addons (Torrentio, Cyberflix, Cinemeta, etc.) with custom manifest URL importing.
- 🎮 **Native VLC & Expo AV Player:** Hardware-accelerated video decoding, multi-track audio selection, integrated and external subtitles, and swipe gestures (brightness, volume, seeking).
- 📥 **Background Download Manager:** Built-in download queue supporting pause, resume, progress monitoring, and background push notifications via `@notifee/react-native`.
- 🔐 **Encrypted Credential Storage:** End-to-end credential encryption using `expo-crypto` for API tokens, account keys, and session cookies.
- 📱 **Android 15 & 16KB Page Alignment:** Pre-configured with patched `libnode.so` and `react-native-vlc-media-player` for modern 16KB kernel architectures.

---

## 🏗️ Architecture

```mermaid
graph TD
    UI[React Native / Expo Frontend] --> Nav[React Navigation 7]
    UI --> Player[Native VLC / Expo AV Player]
    UI --> DM[Background Download Manager]
    
    UI --> EngineBridge[Node.js Mobile JNI Bridge]
    EngineBridge --> Gateway[Embedded Torrent Gateway :8888]
    Gateway --> P2P[BitTorrent Swarm]
    
    UI --> DebridService[Debrid API Client]
    DebridService --> RD[Real-Debrid]
    DebridService --> AD[AllDebrid]
    DebridService --> PM[Premiumize]
    
    UI --> StremioAddons[Stremio Addon Engine]
    StremioAddons --> Cinemeta[Cinemeta Catalog]
    StremioAddons --> Torrentio[Torrentio Scraper]
```

---

## 🚀 Quick Start

### Prerequisites
- **Node.js** (v18 or v20 LTS)
- **pnpm** and **npm**
- **Android Studio** (SDK 34+) or **Xcode** (15+)
- **Expo CLI** (`npm install -g expo-cli`)

### 1. Clone the Repository
```bash
git clone https://github.com/Rohankapoor1904/streamer.git
cd streamer
```

### 2. Install Dependencies & Native Assets
```bash
# Install root dependencies
npm install

# Setup Node.js Mobile native dependencies (automated via postinstall)
pnpm run setup:nodejs-assets
```

### 3. Environment Configuration
Copy `.env.example` to `.env` and configure your API keys:
```bash
cp .env.example .env
```

```env
# Optional external gateway (defaults to embedded local gateway)
GATEWAY_HOST=http://127.0.0.1:8888

# Optional default debrid tokens (can also be entered in App Settings)
REAL_DEBRID_API_KEY=your_key_here
ALLDEBRID_API_KEY=your_key_here
PREMIUMIZE_API_KEY=your_key_here
```

### 4. Run Development Server
```bash
# Start Expo development server
npm start

# Launch on Android device / emulator
npm run android

# Launch on iOS simulator
npm run ios
```

---

## ⚙️ Debrid & Addon Configuration

### Setting up Debrid Services
1. Obtain an API token from your provider:
   - [Real-Debrid API](https://real-debrid.com/apitoken)
   - [AllDebrid API](https://alldebrid.com/apikeys)
   - [Premiumize Account](https://www.premiumize.me/account)
2. Open **ADM Streamer** → Navigate to **Settings** → **Debrid Services**.
3. Paste your token and click **Verify & Save**.

### Adding Custom Stremio Addons
1. In the app, navigate to **Settings** → **Addons**.
2. Click **+ Add Addon** and input any public Stremio manifest URL (e.g. `https://torrentio.strem.fun/manifest.json`).
3. The catalog and stream streams will automatically populate in search and details views.

---

## 🛠️ Testing & Quality Assurance

```bash
# Type check TypeScript & JavaScript files
npm run type-check

# Run unit and integration test suite
npm test

# Run ESLint validation
npm run lint

# Auto-fix linting issues
npm run lint:fix
```

---

## 📦 Building & Releases

### Automated Release Build (Windows PowerShell)
```powershell
powershell -ExecutionPolicy Bypass -File .\build_release.ps1
```

### EAS Cloud Builds
```bash
# Android production build
eas build --platform android --profile production

# iOS production build
eas build --platform ios --profile production
```

### Local Android APK Compilation
```bash
cd android
./gradlew assembleRelease
cd ..
```

Compiled release binaries are published to the [Streamer Releases Hub](https://github.com/Rohankapoor1904/streamer-releases).

---

## 🛡️ Security & Privacy

- **Zero Clear-Text Storage:** All API tokens are hashed and encrypted via `expo-crypto` before persisting to `AsyncStorage`.
- **SSRF Prevention:** Strict URL schema whitelisting prevents malicious redirect loops and local network traversal.
- **Android Network Security Config:** Certificate pinning and strict TLS 1.3 enforcement across all API endpoints.

---

## 🤝 Contributing

Contributions, bug reports, and suggestions are welcome!

1. Fork the Project (`https://github.com/Rohankapoor1904/streamer/fork`)
2. Create your Feature Branch (`git checkout -b feature/NewFeature`)
3. Commit your Changes (`git commit -m 'Add NewFeature'`)
4. Push to the Branch (`git push origin feature/NewFeature`)
5. Open a Pull Request

---

## 📜 License

Distributed under the MIT License. See [`LICENSE`](./LICENSE) for details.

---

<div align="center">
  <sub>Developed with ❤️ by <a href="https://github.com/Rohankapoor1904">Rohan Kapoor</a></sub>
</div>
