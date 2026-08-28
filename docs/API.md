# API Documentation

## Utility Functions

### URL Validator (`src/utils/urlValidator.js`)

#### `validateStreamUrl(url, options)`

Validates streaming URLs for security.

**Parameters:**
- `url` (string): URL to validate
- `options` (object, optional):
  - `allowPrivateIPs` (boolean): Allow private IP addresses (default: false)
  - `requireHTTPS` (boolean): Require HTTPS protocol (default: false)

**Returns:**
```javascript
{
  valid: boolean,
  error: string | null,
  sanitizedUrl: string | null
}
```

**Example:**
```javascript
import { validateStreamUrl } from './utils/urlValidator';

const result = validateStreamUrl('https://torrentio.strem.fun/stream.json');
if (result.valid) {
  // URL is safe to use
  fetch(result.sanitizedUrl);
} else {
  console.error('Invalid URL:', result.error);
}
```

#### `sanitizeUrlForLogging(url)`

Removes sensitive parameters from URLs for safe logging.

**Parameters:**
- `url` (string): URL to sanitize

**Returns:** string - Sanitized URL with sensitive parameters redacted

**Example:**
```javascript
const url = 'https://api.example.com/stream?apikey=secret123';
console.log(sanitizeUrlForLogging(url));
// Output: https://api.example.com/stream?apikey=[REDACTED]
```

#### `validateAddonManifestUrl(manifestUrl)`

Validates addon manifest URLs and extracts domain.

**Parameters:**
- `manifestUrl` (string): Addon manifest URL

**Returns:**
```javascript
{
  valid: boolean,
  domain: string | null
}
```

---

### Secure Storage (`src/utils/secureStorage.js`)

#### `secureSetItem(key, value)`

Securely stores a value with encryption.

**Parameters:**
- `key` (string): Storage key
- `value` (string): Value to encrypt and store

**Returns:** Promise<void>

**Example:**
```javascript
import { secureSetItem } from './utils/secureStorage';

await secureSetItem('@api_key', 'my_secret_key_123');
```

#### `secureGetItem(key)`

Retrieves and decrypts a stored value.

**Parameters:**
- `key` (string): Storage key

**Returns:** Promise<string | null>

**Example:**
```javascript
import { secureGetItem } from './utils/secureStorage';

const apiKey = await secureGetItem('@api_key');
if (apiKey) {
  // Use the decrypted API key
}
```

#### `secureRemoveItem(key)`

Removes an item from secure storage.

**Parameters:**
- `key` (string): Storage key

**Returns:** Promise<void>

#### `migrateToSecureStorage(key)`

Migrates plain text value to encrypted storage.

**Parameters:**
- `key` (string): Storage key

**Returns:** Promise<boolean> - True if migration was performed

**Example:**
```javascript
// Migrate existing plain text API keys
await migrateToSecureStorage('@debrid_api_key');
```

---

### Addon Manager (`src/utils/addons.js`)

#### `fetchAddonManifest(manifestUrl)`

Fetches and parses a Stremio addon manifest.

**Parameters:**
- `manifestUrl` (string): Full URL to manifest.json

**Returns:** Promise<AddonManifest | null>

**AddonManifest Type:**
```javascript
{
  url: string,
  baseUrl: string,
  name: string,
  id: string,
  version: string,
  description: string,
  logo: string | null
}
```

**Example:**
```javascript
const manifest = await fetchAddonManifest('https://torrentio.strem.fun/manifest.json');
if (manifest) {
  console.log(`Loaded addon: ${manifest.name}`);
}
```

#### `fetchStreamsFromAddon(addon, type, id, season, episode, debridProvider, debridApiKey)`

Queries an addon for available streams.

**Parameters:**
- `addon` (object): Addon descriptor with baseUrl and name
- `type` (string): 'movie' or 'series'
- `id` (string): IMDb ID (e.g., 'tt1234567')
- `season` (number, optional): Season number for series
- `episode` (number, optional): Episode number for series
- `debridProvider` (string, optional): Debrid service name
- `debridApiKey` (string, optional): Debrid API key

**Returns:** Promise<Stream[]>

**Stream Type:**
```javascript
{
  url: string | null,
  isTorrent: boolean,
  infoHash: string | null,
  fileIdx: number | null,
  trackers: string[],
  addonName: string,
  addonId: string,
  title: string,
  name: string,
  size: string,
  quality: string,
  languages: string[]
}
```

#### `searchAllAddons(addonList, type, id, season, episode, debridProvider, debridApiKey, onStreamFound)`

Searches multiple addons in parallel with bounded timeout.

**Parameters:**
- `addonList` (array): Array of addon descriptors
- `type` (string): 'movie' or 'series'
- `id` (string): IMDb ID
- `season` (number, optional): Season number
- `episode` (number, optional): Episode number
- `debridProvider` (string, optional): Debrid service
- `debridApiKey` (string, optional): Debrid API key
- `onStreamFound` (function, optional): Callback for streaming results

**Returns:** Promise<Stream[]>

**Features:**
- 8-second global timeout
- Streaming results via callback
- Early termination after 50+ streams
- Response caching (5-minute TTL)

**Example:**
```javascript
const streams = await searchAllAddons(
  addons,
  'movie',
  'tt0111161', // The Shawshank Redemption
  null,
  null,
  'realdebrid',
  'my_api_key',
  (newStreams) => {
    // Streams arrive as they're found
    console.log(`Found ${newStreams.length} new streams`);
  }
);
```

---

### Cinemeta API (`src/utils/cinemeta.js`)

#### `fetchPopular(type, skip)`

Fetches popular movies or series.

**Parameters:**
- `type` (string): 'movie' or 'series'
- `skip` (number): Pagination offset

**Returns:** Promise<Meta[]>

#### `fetchCatalog(type, catalogId, genre, skip)`

Fetches catalog with optional genre filter.

**Parameters:**
- `type` (string): 'movie' or 'series'
- `catalogId` (string): Catalog ID (e.g., 'top')
- `genre` (string, optional): Genre filter
- `skip` (number): Pagination offset

**Returns:** Promise<Meta[]>

#### `searchMetas(type, query)`

Searches for movies or series.

**Parameters:**
- `type` (string): 'movie' or 'series'
- `query` (string): Search query

**Returns:** Promise<Meta[]>

#### `fetchMetaDetail(type, id)`

Fetches detailed metadata for a specific title.

**Parameters:**
- `type` (string): 'movie' or 'series'
- `id` (string): IMDb ID

**Returns:** Promise<Meta | null>

**Meta Type:**
```javascript
{
  id: string,
  type: string,
  name: string,
  poster: string,
  background: string,
  description: string,
  releaseInfo: string,
  imdbRating: string,
  genres: string[],
  cast: string[],
  director: string[],
  videos: Video[]
}
```

---

## Context Providers

### DownloadContext (`src/context/DownloadContext.js`)

Manages download state and operations.

#### Hook: `useDownloads()`

**Returns:**
```javascript
{
  downloads: Download[],
  settings: Settings,
  addons: Addon[],
  addDownload: (url, options) => Promise<boolean>,
  pauseDownload: (id) => void,
  resumeDownload: (id) => void,
  deleteDownload: (id) => void,
  clearCompleted: () => void,
  updateSettings: (newSettings) => Promise<void>,
  addAddon: (manifestUrl) => Promise<boolean>,
  removeAddon: (manifestUrl) => Promise<void>
}
```

**Example:**
```javascript
import { useDownloads } from './context/DownloadContext';

function MyComponent() {
  const { downloads, addDownload } = useDownloads();
  
  const handleAddDownload = async () => {
    const success = await addDownload('https://example.com/video.mp4');
    if (success) {
      console.log('Download added');
    }
  };
  
  return (
    <View>
      {downloads.map(download => (
        <Text key={download.id}>{download.filename}</Text>
      ))}
    </View>
  );
}
```

---

## Components

### ErrorBoundary (`src/components/ErrorBoundary.js`)

React error boundary for graceful error handling.

**Props:**
- `children` (ReactNode): Child components to wrap

**Example:**
```javascript
import ErrorBoundary from './components/ErrorBoundary';

function App() {
  return (
    <ErrorBoundary>
      <MyApp />
    </ErrorBoundary>
  );
}
```

---

## Type Definitions

### Download
```javascript
{
  id: string,
  url: string,
  originalUrl: string,
  type: 'http' | 'torrent',
  filename: string,
  progress: number,
  totalSize: number,
  downloadedSize: number,
  status: 'Queued' | 'Downloading' | 'Paused' | 'Completed' | 'Failed',
  fileUri: string,
  addedAt: number,
  resumeData: any,
  retries: number,
  source: string
}
```

### Settings
```javascript
{
  maxConcurrent: number,
  autoRetry: boolean,
  darkMode: boolean,
  debridProvider: string,
  debridApiKey: string
}
```

### Addon
```javascript
{
  url: string,
  baseUrl: string,
  name: string,
  id: string,
  version: string,
  description: string,
  logo: string | null
}
```
