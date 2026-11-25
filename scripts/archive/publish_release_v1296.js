const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execSync } = require('child_process');
const https = require('https');

// Extract token from origin remote URL securely
const repoDir = path.resolve(__dirname, '..');
const remoteUrl = execSync('git config --get remote.origin.url', { cwd: repoDir, encoding: 'utf8' }).trim();
const tokenMatch = remoteUrl.match(/https:\/\/[^:]+:([^@]+)@/);
if (!tokenMatch) {
  console.error('ERROR: Could not find GitHub token in git remote origin URL');
  process.exit(1);
}
const GITHUB_TOKEN = tokenMatch[1];
const REPO_OWNER = 'Rohankapoor1904';
const REPO_NAME = 'streamer-releases';
const TAG_NAME = 'v1.2.96';
const RELEASE_NAME = '⚡ ADM Streamer v1.2.96 — Hotfix: 100% Native Crash-Free Toggles & Foreground Service';

const RELEASE_BODY = `## ⚡ ADM Streamer v1.2.96 — Hotfix: 100% Crash-Free Toggles & Foreground Service

### ✨ Highlights & Fixes
- 🛡️ **Zero-Crash Addon & Provider Toggles**:
  - Eliminated mixed native/JS animated driver conflict in toggle components that triggered \`Attempting to run JS driven animation on animated node moved to native\`.
  - Converted switches to clean, hardware-fluid spring physics with 100% crash immunity.
- 📱 **Android 14+ Foreground Service Timeout Fix**:
  - Removed deprecated \`dataSync\` foreground service type from background gateway service, eliminating Android's 6-hour \`ForegroundServiceDidNotStopInTimeException\` crash.
  - Retained perpetual \`mediaPlayback\` service type for uninterrupted downloads and torrent gateway playback.
- 🎬 **Video Player Seek Accumulation**:
  - Fixed 10s forward & rewind seek animation accumulation: tapping forward/rewind repeatedly now compounds (+10s -> +20s -> +30s -> +40s) without resetting back to 10s.
  - Extended gesture window to 1000ms with scale spring punch and zero-glitch opacity interpolation.
- ⏱️ **Playback Stability & Watchdog**:
  - Removed 30-minute inactivity pause during active playback.
  - Implemented continuous playback stall watchdog and auto-recovery on premature stream stops.
- 🎨 **Enhanced UI & Themes**:
  - Modern accent palettes (Neon Coral, Cyber Rose, Sunset Flame, Celestial Indigo).

---

### 📥 APK Downloads
| Architecture | File | Description |
|---|---|---|
| **ARM64-v8a (Recommended)** | \`app-arm64-v8a-release.apk\` | Optimized for all modern 64-bit Android devices |
| **ARMeabi-v7a** | \`app-armeabi-v7a-release.apk\` | 32-bit legacy Android phones, tablets & TV boxes |
| **Universal** | \`app-universal-release.apk\` | All-in-one APK compatible with all Android architectures |
| **x86_64** | \`app-x86_64-release.apk\` | 64-bit Android Emulators & Intel/AMD Android devices |
| **x86** | \`app-x86-release.apk\` | 32-bit Android Emulators |
`;

function apiRequest(method, endpoint, body = null, headers = {}) {
  return new Promise((resolve, reject) => {
    const urlObj = new URL(endpoint.startsWith('http') ? endpoint : `https://api.github.com/repos/${REPO_OWNER}/${REPO_NAME}${endpoint}`);
    const reqHeaders = {
      'User-Agent': 'NodeJS-Release-Publisher',
      'Authorization': `token ${GITHUB_TOKEN}`,
      'Accept': 'application/vnd.github.v3+json',
      ...headers,
    };
    if (body && typeof body === 'object' && !Buffer.isBuffer(body)) {
      body = JSON.stringify(body);
      reqHeaders['Content-Type'] = 'application/json';
    }

    const req = https.request(urlObj, { method, headers: reqHeaders }, (res) => {
      let data = [];
      res.on('data', chunk => data.push(chunk));
      res.on('end', () => {
        const buf = Buffer.concat(data);
        const str = buf.toString('utf8');
        try {
          const json = JSON.parse(str);
          if (res.statusCode >= 200 && res.statusCode < 300) {
            resolve(json);
          } else {
            reject(new Error(`API Error ${res.statusCode}: ${json.message || str}`));
          }
        } catch (_) {
          if (res.statusCode >= 200 && res.statusCode < 300) {
            resolve(str);
          } else {
            reject(new Error(`API Error ${res.statusCode}: ${str}`));
          }
        }
      });
    });

    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

function uploadAsset(uploadUrlTemplate, filePath, fileName) {
  return new Promise((resolve, reject) => {
    const uploadUrl = uploadUrlTemplate.replace(/\{(\?name,label|name)\}/, `?name=${encodeURIComponent(fileName)}`);
    const stats = fs.statSync(filePath);
    const readStream = fs.createReadStream(filePath);

    const urlObj = new URL(uploadUrl);
    const req = https.request(urlObj, {
      method: 'POST',
      headers: {
        'User-Agent': 'NodeJS-Release-Publisher',
        'Authorization': `token ${GITHUB_TOKEN}`,
        'Content-Type': 'application/vnd.android.package-archive',
        'Content-Length': stats.size,
      },
    }, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        try {
          const json = JSON.parse(data);
          if (res.statusCode >= 200 && res.statusCode < 300) {
            resolve(json);
          } else {
            reject(new Error(`Upload Error ${res.statusCode}: ${json.message || data}`));
          }
        } catch (_) {
          reject(new Error(`Upload Error ${res.statusCode}: ${data}`));
        }
      });
    });

    req.on('error', reject);
    readStream.pipe(req);
  });
}

function computeFileSha256(filePath) {
  const fileBuffer = fs.readFileSync(filePath);
  return crypto.createHash('sha256').update(fileBuffer).digest('hex');
}

async function uploadToGlacierhosting(filePath, abi) {
  console.log(`Uploading ${path.basename(filePath)} directly to Glacierhosting server...`);
  try {
    execSync(`curl.exe -s -X POST "https://1e4fecb5.glacierhosting.org/api/streamer/update/upload" -F "abi=${abi}" -F "version=1.2.96" -F "version_code=1296" -F "file=@${filePath}"`, {
      encoding: 'utf8',
      stdio: 'inherit',
    });
    console.log(`Uploaded ${path.basename(filePath)} to Glacierhosting successfully.`);
  } catch (err) {
    console.warn(`Glacierhosting upload warning for ${abi}:`, err.message);
  }
}

async function main() {
  const apkDir = path.join(__dirname, '..', 'android', 'app', 'build', 'outputs', 'apk', 'release');
  const filesToUpload = [
    'app-arm64-v8a-release.apk',
    'app-armeabi-v7a-release.apk',
    'app-universal-release.apk',
    'app-x86-release.apk',
    'app-x86_64-release.apk',
  ];

  // Remove bad v1.2.95 release from GitHub
  console.log('[0/5] Purging faulty v1.2.95 release from GitHub...');
  try {
    const oldRel = await apiRequest('GET', '/releases/tags/v1.2.95');
    if (oldRel && oldRel.id) {
      console.log(`Deleting release v1.2.95 (ID: ${oldRel.id})...`);
      await apiRequest('DELETE', `/releases/${oldRel.id}`);
      console.log('Deleted release v1.2.95 from GitHub.');
    }
  } catch (err) {
    console.log('v1.2.95 release already removed or not found.');
  }

  try {
    await apiRequest('DELETE', '/git/refs/tags/v1.2.95');
    console.log('Deleted git tag v1.2.95 from GitHub.');
  } catch (_) {}

  console.log('[1/5] Checking / creating GitHub Release ' + TAG_NAME + '...');
  let release;
  try {
    release = await apiRequest('GET', `/releases/tags/${TAG_NAME}`);
    console.log(`Release ${TAG_NAME} already exists (ID: ${release.id}). Updating body...`);
    release = await apiRequest('PATCH', `/releases/${release.id}`, {
      tag_name: TAG_NAME,
      name: RELEASE_NAME,
      body: RELEASE_BODY,
    });
  } catch (err) {
    console.log(`Creating new release ${TAG_NAME}...`);
    release = await apiRequest('POST', '/releases', {
      tag_name: TAG_NAME,
      target_commitish: 'main',
      name: RELEASE_NAME,
      body: RELEASE_BODY,
      draft: false,
      prerelease: false,
    });
    console.log(`Created release ${TAG_NAME} (ID: ${release.id})`);
  }

  console.log('[2/5] Uploading release APK assets to GitHub Releases...');
  const existingAssets = release.assets || [];
  const fileMetadataMap = {};

  for (const fileName of filesToUpload) {
    const filePath = path.join(apkDir, fileName);
    if (!fs.existsSync(filePath)) {
      console.warn(`WARNING: File not found: ${filePath}`);
      continue;
    }

    const stats = fs.statSync(filePath);
    const sha256 = computeFileSha256(filePath);
    const fileSizeMB = (stats.size / (1024 * 1024)).toFixed(2);

    fileMetadataMap[fileName] = {
      size: stats.size,
      sha256: sha256,
      sizeMB: fileSizeMB,
    };

    const existing = existingAssets.find(a => a.name === fileName);
    if (existing) {
      console.log(`Asset ${fileName} already exists (ID: ${existing.id}). Deleting old asset...`);
      await apiRequest('DELETE', `/releases/assets/${existing.id}`);
      console.log(`Deleted old asset ${fileName}.`);
    }

    console.log(`Uploading ${fileName} (${fileSizeMB} MB, sha256: ${sha256.slice(0, 10)}...)...`);
    const asset = await uploadAsset(release.upload_url, filePath, fileName);
    console.log(`Uploaded ${fileName} successfully (Asset ID: ${asset.id})`);
  }

  console.log('[3/5] Updating README.md on streamer-releases repository...');
  try {
    const fileRes = await apiRequest('GET', '/contents/README.md');
    let content = Buffer.from(fileRes.content, 'base64').toString('utf8');

    content = content.replace(/## 📥 Downloads \(Latest Stable [^)]+\)/, `## 📥 Downloads (Latest Stable ${TAG_NAME})`);
    content = content.replace(/releases\/download\/v[0-9.]+\//g, `releases/download/${TAG_NAME}/`);

    const whatsNewBlock = [
      '---',
      '',
      `## 🆕 What's New in ${TAG_NAME}`,
      '',
      '- 🛡️ **Zero-Crash Addon & Provider Toggles** — eliminated native driver conflicts in toggle components.',
      '- 📱 **Foreground Service Timeout Fix** — removed deprecated dataSync service type to prevent Android 14+ watchdog crash.',
      '- 🎬 **Video Player Seek Accumulation** — 10s forward/rewind button & double-tap now seamlessly compound (+10s, +20s, +30s) within 1000ms active window.',
      '- ⏱️ **Playback Stability & Watchdog** — eliminated sudden pauses during active video streaming, added automatic recovery on stream stall.',
      '- 🎨 **Enhanced UI & Themes** — new streaming accent colors and smooth spring physics.',
      '',
      '---',
    ].join('\n');

    const startMarker = "## 🆕 What's New in";
    const startIndex = content.indexOf('---\n\n' + startMarker);
    if (startIndex !== -1) {
      const after = content.slice(startIndex);
      const endRel = after.indexOf('\n\n---', ('---\n\n' + startMarker).length);
      const end = endRel === -1 ? after.length : startIndex + endRel;
      content = content.slice(0, startIndex) + whatsNewBlock + content.slice(end);
    } else {
      content = content.replace('---\n\n## 🌟 Key Highlights', whatsNewBlock + '\n\n## 🌟 Key Highlights');
    }

    await apiRequest('PUT', '/contents/README.md', {
      message: `docs: update README for release ${TAG_NAME}`,
      content: Buffer.from(content, 'utf8').toString('base64'),
      sha: fileRes.sha,
    });
    console.log('README.md updated on streamer-releases successfully.');
  } catch (err) {
    console.warn('Could not update README.md on streamer-releases:', err.message);
  }

  console.log('[4/5] Syncing OTA Update to Glacierhosting bot server...');
  const abiToFileName = {
    'arm64-v8a': 'app-arm64-v8a-release.apk',
    'armeabi-v7a': 'app-armeabi-v7a-release.apk',
    'universal': 'app-universal-release.apk',
    'x86': 'app-x86-release.apk',
    'x86_64': 'app-x86_64-release.apk',
  };

  // Upload primary APKs to Glacierhosting server
  for (const [abi, fileName] of Object.entries(abiToFileName)) {
    const filePath = path.join(apkDir, fileName);
    if (fs.existsSync(filePath)) {
      await uploadToGlacierhosting(filePath, abi);
    }
  }

  const filesConfig = {};
  for (const [abi, fileName] of Object.entries(abiToFileName)) {
    const meta = fileMetadataMap[fileName];
    if (meta) {
      filesConfig[abi] = {
        filename: fileName,
        size: meta.size,
        sha256: meta.sha256,
        path: `streamer_updates/${fileName}`,
        fallback_url: `https://1e4fecb5.glacierhosting.org/api/streamer/update/download?abi=${abi}`,
      };
    }
  }

  const otaPayload = {
    version: '1.2.96',
    version_code: 1296,
    min_version: '1.0.0',
    can_not_skip: false,
    title: 'Streamer 1.2.96',
    release_date: 'November 2026',
    changelog: [
      '🚀 Streamer Hotfix Update (v1.2.96)!',
      '',
      '• 100% Crash-Free Toggles: Resolved animation driver conflict on Addons & Provider switches.',
      '• Foreground Service Stability: Eliminated Android 14+ dataSync service timeout crash.',
      '• Video Player Seek Accumulation: 10s forward and rewind seek now compound smoothly (+10s, +20s, +30s) when tapped repeatedly.',
      '• Playback Stability & Watchdog: Fixed unexpected sudden pauses and added auto-recovery on stream stall.',
      '• Enhanced UI & Themes: New vibrant accent themes and smooth 60 FPS spring physics.',
    ].join('\n'),
    download_url: 'https://1e4fecb5.glacierhosting.org/api/streamer/update/download?abi=arm64-v8a',
    direct_download_url: 'https://1e4fecb5.glacierhosting.org/api/streamer/update/download?abi=arm64-v8a',
    github_url: 'https://github.com/Rohankapoor1904/streamer-releases/releases/latest',
    files: filesConfig,
  };

  const botConfigFile = 'D:\\bot\\data\\streamer_update.json';
  if (fs.existsSync(path.dirname(botConfigFile))) {
    fs.writeFileSync(botConfigFile, JSON.stringify(otaPayload, null, 2), 'utf8');
    console.log('Updated local D:\\bot\\data\\streamer_update.json');
  }

  console.log('Broadcasting update metadata to Glacierhosting server...');
  try {
    await new Promise((resolve) => {
      const payloadStr = JSON.stringify(otaPayload);
      const req = https.request({
        hostname: '1e4fecb5.glacierhosting.org',
        port: 443,
        path: '/api/streamer/update/set',
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(payloadStr),
          'User-Agent': 'Streamer-Publisher-Node',
        },
      }, (res) => {
        let resData = '';
        res.on('data', chunk => resData += chunk);
        res.on('end', () => {
          console.log(`Glacierhosting live endpoint update confirmed (Status: ${res.statusCode})`);
          resolve(resData);
        });
      });
      req.on('error', (err) => {
        console.warn('Non-fatal error notifying Glacierhosting:', err.message);
        resolve();
      });
      req.write(payloadStr);
      req.end();
    });
  } catch (pushErr) {
    console.warn('Non-fatal error contacting Glacierhosting live endpoint:', pushErr.message);
  }

  console.log('[5/5] GitHub Release and OTA deployment completed successfully!');
  console.log(`Direct release URL: https://github.com/${REPO_OWNER}/${REPO_NAME}/releases/tag/${TAG_NAME}`);
  console.log(`Latest release URL: https://github.com/Rohankapoor1904/streamer-releases/releases/latest`);
}

main().catch((err) => {
  console.error('FATAL PUBLISH ERROR:', err);
  process.exit(1);
});
