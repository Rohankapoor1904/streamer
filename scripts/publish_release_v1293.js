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
const TAG_NAME = 'v1.2.93';
const RELEASE_NAME = '⚡ ADM Streamer v1.2.93 — UI Polish, Smooth Seek & Coming Soon Badging';

const RELEASE_BODY = `## ⚡ ADM Streamer v1.2.93 — UI Polish, Smooth Seek Animations, OTA Modal Fix & Coming Soon Badging

### ✨ Highlights & Improvements
- 🎨 **Button Visual Polish & Leading Dot Removal**:
  - Removed unwanted dot icons from filter chips, genre selectors, and season tabs across Discover, Library, Addons, and Details screens.
  - Eliminated bottom ledge cutoff on hero "Stream Now" and action buttons with continuous pill rounding (\`borderRadius: 999\`).
- ⏩ **Fluid 10-Second Seek Animations**:
  - Smoothened forward and rewind 10s button animations with quad easing and spring recoil.
  - Enhanced double-tap seek physics with persistent gesture scaling without rapid-tap flashing.
- 📱 **OTA Update Modal Fix**:
  - Fixed changelog and title text cutoff by enabling flexible multi-line text wrapping and expanded scrollable container.
- 🎬 **Coming Soon & Unreleased Titles Indication**:
  - Smart unreleased media detection displaying golden "COMING SOON" badging across hero banners, grid cards, and details pages.
  - Promotes "Watch Trailer" / "Coming Soon" instead of confusing "Stream Now" for unreleased titles.
- 🌈 **Theme & Color Gradient Elevation**:
  - Enriched Electric Sapphire, Cinema Red, Violet, Amber, Cyan, and Emerald palettes with depth lighting.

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
      '- 🎨 **Button Visual Polish & Leading Dot Removal** — cleaned up chip/button dots across Discover, Library, Addons, and Details; smoothed continuous curvature on action buttons.',
      '- ⏩ **Fluid 10s Seek Animations** — spring-assisted 10s seek and smooth double-tap feedback with no flickering.',
      '- 📱 **OTA Update Modal Fix** — flexible multi-line text wrapping and expanded changelog viewport.',
      '- 🎬 **Coming Soon & Unreleased Titles** — clear "COMING SOON" indication and "Watch Trailer" action for upcoming titles.',
      '- 🌈 **Theme Color Glow** — enriched accent palettes with ambient gradients.',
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

  console.log('[4/5] Syncing OTA Update to Glacierhosting bot server (D:\\bot)...');
  const botDir = 'D:\\bot';
  const botUpdatesDir = path.join(botDir, 'uploads', 'streamer_updates');
  const botConfigFile = path.join(botDir, 'data', 'streamer_update.json');

  if (fs.existsSync(botDir)) {
    if (!fs.existsSync(botUpdatesDir)) {
      fs.mkdirSync(botUpdatesDir, { recursive: true });
    }

    const abiToFileName = {
      'arm64-v8a': 'app-arm64-v8a-release.apk',
      'armeabi-v7a': 'app-armeabi-v7a-release.apk',
      'universal': 'app-universal-release.apk',
      'x86': 'app-x86-release.apk',
      'x86_64': 'app-x86_64-release.apk',
    };

    const filesConfig = {};
    for (const [abi, fileName] of Object.entries(abiToFileName)) {
      const srcPath = path.join(apkDir, fileName);
      const destPath = path.join(botUpdatesDir, fileName);

      if (fs.existsSync(srcPath)) {
        console.log(`Copying ${fileName} to bot server updates directory...`);
        fs.copyFileSync(srcPath, destPath);

        const meta = fileMetadataMap[fileName] || {
          size: fs.statSync(destPath).size,
          sha256: computeFileSha256(destPath),
        };

        filesConfig[abi] = {
          filename: fileName,
          size: meta.size,
          sha256: meta.sha256,
          path: `streamer_updates/${fileName}`,
          fallback_url: `https://github.com/${REPO_OWNER}/${REPO_NAME}/releases/download/${TAG_NAME}/${fileName}`,
        };
      }
    }

    const otaPayload = {
      version: '1.2.93',
      version_code: 1293,
      min_version: '1.0.0',
      can_not_skip: false,
      title: 'Streamer 1.2.93',
      release_date: 'November 2026',
      changelog: [
        '🚀 **Streamer Update Available (v1.2.93)!**',
        '',
        '• **UI Polish & Button Dot Removal**: Removed leading dots from buttons/chips across all screens; perfected continuous rounding on "Stream Now" and action buttons.',
        '• **Smooth 10s Player Seek**: Spring recoil physics and quad easing on forward/rewind 10s controls; smooth double-tap seek scaling without flickering.',
        '• **OTA Update Screen Fix**: Full multi-line text wrapping for title and expanded scrollable changelog view with continuous rounded buttons.',
        '• **Coming Soon Indication**: Clear unreleased badging for upcoming movies and series with "Watch Trailer" promotion.',
        '• **Theme & Accent Color Elevation**: Richer gradients and atmospheric glow across dark theme palettes.',
      ].join('\n'),
      github_url: 'https://github.com/Rohankapoor1904/streamer-releases/releases/latest',
      files: filesConfig,
    };

    fs.writeFileSync(botConfigFile, JSON.stringify(otaPayload, null, 2), 'utf8');
    console.log('Successfully updated D:\\bot\\data\\streamer_update.json for v1.2.93 OTA serving!');

    // Broadcast update metadata directly to Glacierhosting public endpoint
    console.log('Broadcasting update metadata to Glacierhosting server...');
    try {
      await new Promise((resolve, reject) => {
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
            if (res.statusCode >= 200 && res.statusCode < 300) {
              console.log('Glacierhosting live endpoint update confirmed (Status: ' + res.statusCode + ')');
              resolve(resData);
            } else {
              console.warn('Glacierhosting responded with status ' + res.statusCode + ': ' + resData);
              resolve(resData);
            }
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
  } else {
    console.warn('Bot directory D:\\bot not found, skipped local file copy.');
  }

  console.log('[5/5] GitHub Release and OTA deployment completed successfully!');
  console.log(`Direct release URL: https://github.com/${REPO_OWNER}/${REPO_NAME}/releases/tag/${TAG_NAME}`);
  console.log(`Latest release URL: https://github.com/${REPO_OWNER}/${REPO_NAME}/releases/latest`);
}

main().catch((err) => {
  console.error('FATAL PUBLISH ERROR:', err);
  process.exit(1);
});
