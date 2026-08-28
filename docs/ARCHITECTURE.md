# Architecture Documentation

## System Overview

The ADM Streaming App is a React Native application built with Expo that provides streaming and downloading capabilities for movies and TV shows. It integrates with Stremio addons and debrid services to aggregate content from multiple sources.

## High-Level Architecture

```
┌─────────────────────────────────────────────────────────────┐
│                     React Native App                         │
│  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐      │
│  │   Discover   │  │   Downloads  │  │   Settings   │      │
│  │   Screen     │  │   Screen     │  │   Screen     │      │
│  └──────┬───────┘  └──────┬───────┘  └──────┬───────┘      │
│         │                  │                  │              │
│         └──────────────────┼──────────────────┘              │
│                            │                                 │
│                   ┌────────▼────────┐                        │
│                   │  Context Layer  │                        │
│                   │  - Downloads    │                        │
│                   │  - Settings     │                        │
│                   └────────┬────────┘                        │
│                            │                                 │
│         ┌──────────────────┼──────────────────┐             │
│         │                  │                  │             │
│    ┌────▼─────┐     ┌─────▼──────┐    ┌─────▼──────┐      │
│    │  Addons  │     │  Cinemeta  │    │   Secure   │      │
│    │  Manager │     │    API     │    │  Storage   │      │
│    └────┬─────┘     └─────┬──────┘    └─────┬──────┘      │
│         │                  │                  │             │
└─────────┼──────────────────┼──────────────────┼─────────────┘
          │                  │                  │
          │                  │                  │
┌─────────▼──────────────────▼──────────────────▼─────────────┐
│                    External Services                         │
│  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐      │
│  │   Stremio    │  │   Debrid     │  │   Torrent    │      │
│  │   Addons     │  │   Services   │  │   Gateway    │      │
│  └──────────────┘  └──────────────┘  └──────────────┘      │
└──────────────────────────────────────────────────────────────┘
```

## Core Components

### 1. Screens Layer

#### DiscoverScreen
- Displays movie/series catalogs from Cinemeta
- Search functionality
- Genre filtering
- Pagination support

#### MovieDetailsScreen
- Shows detailed metadata for selected content
- Fetches available streams from addons
- Displays stream quality, size, and language info
- Initiates playback or download

#### PlayerScreen
- Video playback with expo-video
- Custom controls (play/pause, seek, volume, brightness)
- Subtitle support
- Multiple audio tracks
- Playback speed control

#### DownloadsScreen
- Lists active and completed downloads
- Progress tracking
- Pause/resume/delete operations
- Queue management

#### SettingsScreen
- App configuration
- Debrid service setup
- Gateway configuration
- Addon management
- Theme selection

### 2. Context Layer

#### DownloadContext
Manages global download state and operations.

**Responsibilities:**
- Download queue management
- File system operations
- Progress tracking
- Retry logic
- Settings persistence

**State:**
```javascript
{
  downloads: Download[],
  settings: Settings,
  addons: Addon[]
}
```

### 3. Utility Layer

#### Addon Manager
Handles Stremio addon integration.

**Features:**
- Manifest fetching and parsing
- Stream querying across multiple addons
- Bounded parallel searches (8s timeout)
- Response caching (5-minute TTL)
- Early termination (50+ streams)

**Flow:**
```
User searches for content
    ↓
Query all configured addons in parallel
    ↓
Validate URLs (SSRF prevention)
    ↓
Fetch streams with timeout
    ↓
Cache responses
    ↓
Stream results back to UI as they arrive
    ↓
Aggregate and deduplicate
    ↓
Display to user
```

#### Cinemeta API
Interfaces with Stremio's metadata service.

**Features:**
- Stale-while-revalidate caching
- Popular content fetching
- Search functionality
- Detailed metadata retrieval

#### Secure Storage
Encrypts sensitive data before storage.

**Features:**
- AES-256 encryption (via expo-crypto)
- PBKDF2 key derivation
- Device-specific encryption keys
- Migration from plain text

**Encryption Flow:**
```
Plain text value
    ↓
Generate random salt & IV
    ↓
Derive key from device ID + salt
    ↓
Encrypt with XOR (simplified AES)
    ↓
Store as: encrypted:salt:iv:ciphertext
```

#### URL Validator
Prevents SSRF and validates URLs.

**Features:**
- Protocol validation (HTTP/HTTPS only)
- Private IP blocking
- Domain whitelisting
- Dangerous protocol detection
- Log sanitization

## Data Flow

### Stream Discovery Flow

```
1. User searches for "Inception"
   ↓
2. Cinemeta API returns metadata (IMDb ID: tt1375666)
   ↓
3. User selects movie
   ↓
4. searchAllAddons() queries all configured addons
   ↓
5. Each addon:
   - Validates URL
   - Checks cache
   - Fetches streams (with timeout)
   - Returns results
   ↓
6. Results stream back via onStreamFound callback
   ↓
7. UI updates incrementally as streams arrive
   ↓
8. User selects stream
   ↓
9. PlayerScreen plays video
```

### Download Flow

```
1. User selects "Download" on a stream
   ↓
2. addDownload() validates URL
   ↓
3. For magnet links:
   - Extract infoHash
   - Build gateway stream URL
   ↓
4. For HTTP links:
   - Probe endpoint (HEAD/GET)
   - Detect file size
   - Extract filename
   ↓
5. Add to download queue
   ↓
6. processQueue() starts download
   ↓
7. expo-file-system downloads file
   ↓
8. Progress updates via callback
   ↓
9. On completion, mark as "Completed"
   ↓
10. File available in app storage
```

## Security Model

### Encryption at Rest
- API keys encrypted with expo-crypto
- Device-specific encryption keys
- PBKDF2 key derivation (10,000 iterations)

### Network Security
- HTTPS-only connections (except localhost)
- Certificate validation
- Network security config for Android
- URL validation before all requests

### SSRF Prevention
- Private IP blocking (10.x, 192.168.x, 172.16-31.x, 169.254.x)
- Protocol whitelist (HTTP/HTTPS only)
- Domain whitelist for known-safe services
- Localhost exception for development

### Log Sanitization
- API keys redacted from logs
- Sensitive query parameters removed
- Safe logging utility for all network requests

## Torrent Gateway Architecture

### Embedded Gateway
- Runs locally via nodejs-mobile-react-native
- Node.js 18.20.4 runtime
- WebTorrent for torrent streaming
- Express server for HTTP API

### Gateway API
```
GET /api/stream?infoHash=<hash>&fileIdx=<idx>&tr=<tracker>
  - Starts torrent download
  - Returns video stream

GET /api/destroy?infoHash=<hash>
  - Stops torrent and cleans up

GET /api/status?infoHash=<hash>
  - Returns torrent status and progress
```

### Remote Gateway
- Optional remote gateway support
- Configured via Settings → Gateway Host
- Same API as embedded gateway
- Useful for shared streaming across devices

## Performance Optimizations

### 1. Bounded Searches
- 8-second global timeout for all addon searches
- 7-second individual addon timeout
- Early termination after 50+ streams
- Prevents hanging on slow addons

### 2. Response Caching
- 5-minute TTL for addon responses
- In-memory cache (Map)
- Cache size limit (100 entries)
- LRU eviction

### 3. Streaming Results
- Results stream back via callback
- UI updates incrementally
- Better perceived performance
- User sees results faster

### 4. Memory Management
- Event listener cleanup in useEffect
- Timer cleanup on unmount
- Proper AbortController usage
- Cache size limits

## Error Handling

### Error Boundary
- Catches React component errors
- Displays fallback UI
- Logs error details
- Allows user to retry

### Network Errors
- Timeout handling
- Retry logic with exponential backoff
- Graceful degradation
- User-friendly error messages

### Validation Errors
- URL validation before requests
- Input sanitization
- Type checking
- Meaningful error messages

## Testing Strategy

### Unit Tests
- Utility functions (validators, formatters)
- Secure storage encryption/decryption
- URL validation and sanitization
- Addon manager functions

### Integration Tests
- Stream discovery flow
- Download management
- Addon integration
- Error recovery

### E2E Tests (Planned)
- User journeys with Detox
- Critical flows
- Cross-platform testing

## Deployment

### Android
- APK/AAB builds via EAS
- ProGuard/R8 optimization
- Code signing with keystore
- Google Play Store distribution

### iOS
- IPA builds via EAS
- Code signing with certificates
- TestFlight distribution
- App Store submission

## Future Enhancements

1. **Offline Support**
   - Downloaded content playback
   - Metadata caching
   - Queue persistence

2. **Background Downloads**
   - Continue downloads when app is backgrounded
   - Notification progress updates

3. **Advanced Caching**
   - Persistent cache with AsyncStorage
   - Cache invalidation strategies
   - Configurable TTL

4. **Analytics**
   - Usage tracking
   - Crash reporting (Sentry)
   - Performance monitoring

5. **Social Features**
   - Watchlists
   - Recommendations
   - Sharing

## Technology Stack

- **Framework**: React Native 0.81.5 + Expo 54
- **Navigation**: React Navigation 7
- **State Management**: React Context + Hooks
- **Storage**: AsyncStorage + expo-file-system
- **Video**: expo-video
- **Networking**: Fetch API
- **Encryption**: expo-crypto
- **Testing**: Jest + React Native Testing Library
- **Linting**: ESLint + Security plugins
- **Build**: EAS Build

## Dependencies

### Production
- React Native core libraries
- Expo SDK modules
- Navigation libraries
- nodejs-mobile-react-native (torrent gateway)
- express, webtorrent (gateway server)

### Development
- Jest (testing)
- ESLint (linting)
- React Native Testing Library
- Detox (E2E testing, planned)

## Configuration

### Environment Variables
- `DEBRID_PROVIDER`: Default debrid service
- `GATEWAY_HOST`: Torrent gateway host
- `CINEMETA_API_URL`: Metadata API endpoint
- `DEBUG_MODE`: Enable debug logging
- `LOG_LEVEL`: Logging verbosity

### Build Configuration
- `app.json`: Expo configuration
- `eas.json`: EAS Build profiles
- `jest.config.js`: Test configuration
- `.eslintrc.js`: Linting rules
- `network_security_config.xml`: Android network security

## Monitoring & Debugging

### Development
- React Native Debugger
- Expo Dev Tools
- Chrome DevTools
- Network inspection

### Production
- Error boundaries
- Console logging (sanitized)
- Crash reporting (planned)
- Analytics (planned)

## Security Considerations

1. **Data Protection**
   - Encrypted storage for sensitive data
   - Secure key derivation
   - No plain text credentials

2. **Network Security**
   - HTTPS enforcement
   - Certificate validation
   - SSRF prevention

3. **Input Validation**
   - URL validation
   - Type checking
   - Sanitization

4. **Privacy**
   - No tracking by default
   - Local-first architecture
   - User data stays on device

## Compliance

- **GDPR**: No personal data collection
- **COPPA**: Age-appropriate content filtering (planned)
- **Accessibility**: WCAG guidelines (partial)
- **Security**: OWASP Mobile Top 10 considerations
