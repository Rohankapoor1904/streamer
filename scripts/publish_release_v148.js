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
const TAG_NAME = 'v1.2.48';
const RELEASE_NAME = '🎬 ADM Streamer v1.2.48';

const RELEASE_BODY = `## 🎬 ADM Streamer v1.2.48 — Modern Video Player Evolution & Power-User Features

### ✨ Highlights & What's New
- 🌓 **Dual-Edge Vertical Gesture HUDs (MX Player / Infuse Style)**: Swiping the left screen edge brings up a vertical brightness slider directly under your left thumb; swiping the right edge controls volume under your right thumb. Center floating HUD is reserved for horizontal seek.
- ⏱️ **Intelligent "Ends At" Time (Apple TV / Infuse Style)**: Live calculation showing exact wall-clock finish time (e.g. \`1:15 PM • Ends 2:45 PM\`) adjusted in real-time for playback speed. Tap the clock pill to cycle between Full, Clock Only, and Ends Only modes.
- 🌙 **Auto-Sleep Timer**: Built-in sleep timer with options for \`15m\`, \`30m\`, \`45m\`, \`60m\`, \`90m\`, and \`End of Video\`. Includes an illuminated countdown badge in the top header and automatically pauses playback.
- 📷 **Native Frame Snapshot**: High-definition video frame capture directly from the VLC hardware decoder without UI overlays or watermarks, complete with camera shutter flash animation.
- 🔁 **Single Video Repeat Mode (A-B Looping)**: Seamless loop toggle for music videos, workouts, guides, and ambient clips with automatic replay.
- ⛶ **2.35:1 Cinema Aspect Ratio**: New anamorphic widescreen framing mode alongside Fit, Fill (Zoom), and Stretch, with instant floating toast feedback.
- ⏩ **Cumulative Double-Tap Seek**: Rapid chained taps accumulate seconds (+10s, +20s, +30s...) with frosted glass ripple badges.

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
      '- 🌓 **Dual-Edge Gesture HUDs** — MX Player style vertical brightness slider on the left edge and volume slider on the right edge under your thumbs.',
      '- ⏱️ **Intelligent "Ends At" Time** — Apple TV/Infuse style real-time calculation showing exact finish time (e.g. `1:15 PM • Ends 2:45 PM`) adjusted for playback speed, with tap-to-cycle clock modes.',
      '- 🌙 **Sleep Timer** — set timer for 15m, 30m, 45m, 60m, 90m, or End of Video with glowing countdown badge in top header.',
      '- 📷 **Native Frame Snapshot** — VLC hardware decoder snapshot with camera flash animation to save watermark-free frames.',
      '- 🔁 **Single Video Repeat Mode** — seamless loop toggle for music, guides, or clips.',
      '- ⛶ **2.35:1 Cinema Aspect Ratio** — expanded aspect ratio options with instant floating toast feedback.',
      '- ⏩ **Cumulative Double-Tap Seek** — dynamic seconds accumulation (+10s, +20s, +30s...) with sleek multi-chevron ripple badges.',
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
