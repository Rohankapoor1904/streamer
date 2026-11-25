const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');
const https = require('https');

// Extract token from origin remote URL securely without logging
const remoteUrl = execSync('git config --get remote.origin.url', { encoding: 'utf8' }).trim();
const tokenMatch = remoteUrl.match(/https:\/\/[^:]+:([^@]+)@/);
if (!tokenMatch) {
  console.error('ERROR: Could not find GitHub token in git remote origin URL');
  process.exit(1);
}
const GITHUB_TOKEN = tokenMatch[1];
const REPO_OWNER = 'Rohankapoor1904';
const REPO_NAME = 'streamer-releases';
const TAG_NAME = 'v1.2.50';
const RELEASE_NAME = '⚡ ADM Streamer v1.2.50';

const RELEASE_BODY = `## ⚡ ADM Streamer v1.2.50 — Player Timeline Fix & Instant Startup Audio Sync

### ✨ Highlights & Bug Fixes
- 🛠️ **Scrubber Timeline Glitch Resolved**: Eliminated the distorted vertical box artifact that appeared when scrubbing/dragging the player timestamp. Scrubber dot now renders smoothly without obstructing the video, while real-time drag preview time remains clearly visible on the bottom-left timestamp.
- ⚡ **Instant Startup Audio/Video Sync**: Removed artificial showcase delay (\`MIN_OVERLAY_DISPLAY_MS = 0\`) and streamlined dismiss animation to 200ms. Media frames and audio now begin simultaneously without the loading title animation persisting over active playback.
- ⏩ **Kinetic 10s Center Transport Controls**: Mechanical spring bounce (\`scale: 0.82 -> 1.0\`), micro-tilt rotations (\`-24°\` / \`+24°\`), and tactile haptic pulse triggers.
- 🌊 **Curved Acoustic Double-Tap Seek Wave**: YouTube/Netflix style full-screen height curved arc overlays with cascading 3-chevron light waves and floating luminous delta pill.
- 🔥 **Dynamic Seeder Swarm Health & Spec Badges**: High Health (\`🔥 50+ seeds\`), Good Health (\`⚡ 10-49 seeds\`), sparkling \`✨ 4K\` badges, Dolby Vision/HDR chips in amber, and Dolby Atmos in violet.

---

### 📥 APK Downloads
| Architecture | File | Description |
|---|---|---|
| **ARM64-v8a (Recommended)** | \`app-arm64-v8a-release.apk\` | Optimized for all modern Android devices |
| **ARMeabi-v7a** | \`app-armeabi-v7a-release.apk\` | 32-bit legacy Android phones & tablets |
| **Universal** | \`app-universal-release.apk\` | All-in-one APK for all Android architectures |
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

async function main() {
  console.log(`[1/4] Checking / creating GitHub Release ${TAG_NAME}...`);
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

  const apkDir = path.join(__dirname, '..', 'android', 'app', 'build', 'outputs', 'apk', 'release');
  const filesToUpload = [
    'app-arm64-v8a-release.apk',
    'app-armeabi-v7a-release.apk',
    'app-universal-release.apk',
  ];

  console.log('[2/4] Uploading release APK assets...');
  const existingAssets = release.assets || [];
  for (const fileName of filesToUpload) {
    const filePath = path.join(apkDir, fileName);
    if (!fs.existsSync(filePath)) {
      console.warn(`WARNING: File not found: ${filePath}`);
      continue;
    }

    const existing = existingAssets.find(a => a.name === fileName);
    if (existing) {
      console.log(`Asset ${fileName} already exists (ID: ${existing.id}). Deleting old asset...`);
      await apiRequest('DELETE', `/releases/assets/${existing.id}`);
      console.log(`Deleted old asset ${fileName}.`);
    }

    const fileSizeMB = (fs.statSync(filePath).size / (1024 * 1024)).toFixed(2);
    console.log(`Uploading ${fileName} (${fileSizeMB} MB)...`);
    const asset = await uploadAsset(release.upload_url, filePath, fileName);
    console.log(`Uploaded ${fileName} successfully (Asset ID: ${asset.id})`);
  }

  console.log('[3/4] Updating README.md on streamer-releases repository...');
  try {
    const fileRes = await apiRequest('GET', '/contents/README.md');
    let content = Buffer.from(fileRes.content, 'base64').toString('utf8');

    // Update download headers and links
    content = content.replace(/## 📥 Downloads \(Latest Stable [^)]+\)/, `## 📥 Downloads (Latest Stable ${TAG_NAME})`);
    content = content.replace(/releases\/download\/v[0-9.]+\//g, `releases/download/${TAG_NAME}/`);

    const whatsNewBlock = [
      '---',
      '',
      `## 🆕 What's New in ${TAG_NAME}`,
      '',
      '- 🛠️ **Scrubber Timeline Glitch Resolved** — fixed the distorted vertical box artifact appearing when dragging the player timestamp.',
      '- ⚡ **Instant Startup Audio/Video Sync** — eliminated artificial 2.8s showcase delay (MIN_OVERLAY_DISPLAY_MS=0) and streamlined fade out so media frames and voice begin simultaneously.',
      '- ⏩ **Kinetic 10-Second Transport Buttons** — mechanical spring bounce, micro-tilt rotation (-24° / +24°), and tactile haptics.',
      '- 🌊 **Curved Double-Tap Seek Wave** — YouTube/Netflix style full-height curved arc overlays with cascading 3-chevron light waves and animated delta pill (+10s, +20s, +30s...).',
      '- 🔥 **Dynamic Seeder Swarm Badges** — streams show real-time swarm health (🔥 50+ seeds emerald pill, ⚡ 10-49 seeds cyan pill).',
      '- ✨ **Luminous 4K & Spec Badges** — sparkling 4K Ultra HD badges, Dolby Vision/HDR chips in vibrant amber, and Dolby Atmos in violet.',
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

    content = content.split('---\n\n---\n\n## 🌟 Key Highlights').join('---\n\n## 🌟 Key Highlights');

    await apiRequest('PUT', '/contents/README.md', {
      message: `docs: update README for release ${TAG_NAME}`,
      content: Buffer.from(content, 'utf8').toString('base64'),
      sha: fileRes.sha,
    });
    console.log('README.md updated on streamer-releases successfully.');
  } catch (err) {
    console.warn('Could not update README.md on streamer-releases:', err.message);
  }

  console.log('[4/4] Release publishing completed successfully!');
  console.log(`Direct release URL: https://github.com/${REPO_OWNER}/${REPO_NAME}/releases/tag/${TAG_NAME}`);
  console.log(`Latest release URL: https://github.com/${REPO_OWNER}/${REPO_NAME}/releases/latest`);
}

main().catch((err) => {
  console.error('FATAL PUBLISH ERROR:', err);
  process.exit(1);
});
