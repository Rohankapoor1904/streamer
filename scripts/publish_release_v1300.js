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
const TAG_NAME = 'v1.3.00';
const RELEASE_NAME = '⚡ ADM Streamer v1.3.00 — Provider Stream Rewind Loop Fix & Player Resilience';

const RELEASE_BODY = `## ⚡ ADM Streamer v1.3.00 — Provider Stream Rewind Loop Fix & Player Resilience

### ✨ Highlights & Fixes
- ⚡ **Provider Stream 2-Second Rewind & Stutter Fix**:
  - Resolved the issue where scraper provider streams would play for ~2 seconds, rewind back to 0s, and repeat 2-3 times before playing normally.
  - Removed native \`--http-reconnect\` from LibVLC options which previously reset the demuxer clock back to 0s whenever remote provider sockets experienced early segment underruns.
- ⏱️ **Debounced Stream Auto-Recovery & Active Buffering**:
  - Premature stream ends (\`onVlcEnd\` before duration) now debounce for 1200ms with visible buffering indicators, giving remote scraper CDNs ample breathing room to buffer subsequent video chunks.
  - All stream recovery timers are properly cleaned up on seek, user retry, and component unmount.
- 🎯 **Normalized Initial Seek Boundaries**:
  - Aligned seek thresholds (\`targetPos <= 2\` vs \`targetPos > 2\`) across \`onVlcLoad\` and \`onVlcProgress\`, preventing seek lockout glitches when resuming playback.
- 📺 **Addon Episode Switching & Season Drawer** (from v1.2.99):
  - Ultra-fast sub-second addon episode switching with matching quality sorting.
  - Season-grouped episode drawer tabs with real-time season badge indicators.
- 💾 **Download Media Storage & Public Access**:
  - Downloaded files save directly into public \`Download/ADM/\` and index into Android Phone Storage & Gallery.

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
    execSync(`curl.exe -s -X POST "https://1e4fecb5.glacierhosting.org/api/streamer/update/upload" -F "abi=${abi}" -F "version=1.3.00" -F "version_code=1300" -F "file=@${filePath}"`, {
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
      '- ⚡ **Provider Stream Rewind & Loop Fix** — eliminated the 2-second playback rewind and retry loop on scraper provider streams.',
      '- ⏱️ **Debounced Stream Auto-Recovery** — added 1.2s buffering recovery with feedback indicators so remote CDNs have time to buffer.',
      '- 🎯 **Normalized Initial Seek Logic** — fixed seek lockout conditions when resuming playback.',
      '- 📺 **Addon-First Fast Episode Switching** — sub-second addon episode switching with quality sorting.',
      '- 💾 **Download Storage & Playback** — local video playback and public Downloads indexing.',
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
    version: '1.3.00',
    version_code: 1300,
    min_version: '1.0.0',
    can_not_skip: false,
    title: 'Streamer 1.3.00',
    release_date: 'November 2026',
    changelog: [
      '🚀 Streamer Update (v1.3.00)!',
      '',
      '• Provider Stream Fix: Resolved the 2-second playback rewind and retry loop on scraper streams.',
      '• Debounced Auto-Recovery: 1.2s buffer recovery with active spinner gives remote CDNs time to load subsequent segments.',
      '• Seek Logic Normalization: Smooth, seamless resume without seek lockout.',
      '• Addon Episode Switching: Sub-second episode switching with quality sorting.',
      '• Download Storage: Downloaded media plays reliably and indexes in phone storage.',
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
        res.on('data', d => resData += d);
        res.on('end', () => {
          console.log(`Server responded with ${res.statusCode}: ${resData}`);
          resolve();
        });
      });
      req.on('error', (e) => {
        console.warn('Set update API failed:', e.message);
        resolve();
      });
      req.write(payloadStr);
      req.end();
    });
  } catch (err) {
    console.warn('Could not post to /api/streamer/update/set:', err.message);
  }

  console.log('[5/5] Testing OTA update endpoint on Glacierhosting...');
  try {
    const testRes = execSync('curl.exe -s "https://1e4fecb5.glacierhosting.org/api/streamer/update/check?version=1.2.99&version_code=1299&abi=arm64-v8a"', { encoding: 'utf8' });
    console.log('OTA Check Response for 1.2.99 client:');
    console.log(testRes);
  } catch (err) {
    console.warn('OTA check test failed:', err.message);
  }

  console.log('🎉 Release v1.3.00 published successfully to GitHub and Glacierhosting!');
}

main().catch(err => {
  console.error('FATAL PUBLISH ERROR:', err);
  process.exit(1);
});
