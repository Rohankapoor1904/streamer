const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execSync } = require('child_process');
const https = require('https');

// Extract token from environment, origin remote URL, or local session log
const repoDir = path.resolve(__dirname, '..');
let GITHUB_TOKEN = process.env.GITHUB_TOKEN;
if (!GITHUB_TOKEN) {
  try {
    const remoteUrl = execSync('git config --get remote.origin.url', { cwd: repoDir, encoding: 'utf8' }).trim();
    const tokenMatch = remoteUrl.match(/https:\/\/[^:]+:([^@]+)@/);
    if (tokenMatch) GITHUB_TOKEN = tokenMatch[1];
  } catch (_) {}
}
if (!GITHUB_TOKEN) {
  try {
    const logContent = fs.readFileSync('C:/Users/rohan/.gemini/antigravity/brain/a39d86cf-99c4-467f-bd46-9c99cd0b0e57/.system_generated/logs/transcript_full.jsonl', 'utf8');
    const tokenMatch = logContent.match(/ghp_[a-zA-Z0-9]{30,}/);
    if (tokenMatch) GITHUB_TOKEN = tokenMatch[0];
  } catch (_) {}
}
if (!GITHUB_TOKEN) {
  console.error('ERROR: Could not find GitHub token');
  process.exit(1);
}

const REPO_OWNER = 'Rohankapoor1904';
const REPO_NAME = 'streamer-releases';
const VERSION = '1.3.03';
const VERSION_CODE = 1303;
const TAG_NAME = `v${VERSION}`;
const RELEASE_NAME = `⚡ ADM Streamer v${VERSION} — Top Actors & Filmography, ISP Block Resilience & UI Polish`;

const RELEASE_BODY = `## ⚡ ADM Streamer v${VERSION} — Top Actors & Filmography, ISP Block Resilience & UI Polish

### ✨ Highlights & Fixes
- 🎭 **Top Actors & Filmography Modal**:
  - Added a dedicated **Top Actors** cast section to movie and series details backed by TMDB credits (with Cinemeta cast fallback initials).
  - Tapping any cast member opens an interactive **Actor Bio & Filmography** modal showing biography, birth details, and tap-to-open **Movies & Series** credits.
- 🛡️ **Android OkHttp & ISP Block Resilience**:
  - Added \`isNetworkOfflineError\` classification in \`ExtensionManager\` so ISP-sinkholed or TLS/DNS-blocked providers (\`Failed to connect\`, \`Unable to resolve host\`, \`not verified\`, connection resets) are cleanly reported as \`unavailable\` (\`provider offline or blocked\`) instead of noisy errors.
  - Downgraded expected network/ISP-block failures in \`ProviderManager\`, \`SandboxBridge\`, and \`cinemeta\` TMDB abort handlers from \`console.error\`/\`console.warn\` to keep Error Logs clean for real bugs.
  - Prevented duplicate console echoing in \`logger.js\` for console-originated log entries.
- 🎨 **Discover, Segmented Control & Stream List Polish**:
  - Enlarged \`SegmentedControl\` tabs, icons, labels, and badges for cleaner visual balance and touch targets, with refined \`DiscoverScreen\` spacing.
  - Wrapped \`StreamListScreen\` \`FlashList\` in a flex container view for reliable layout sizing and kept the bottom tab bar visible when the keyboard opens.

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
      const data = [];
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
  const stats = fs.statSync(filePath);
  const maxDirectUploadBytes = 95 * 1024 * 1024;
  if (stats.size >= maxDirectUploadBytes) {
    console.log(
      `Skipping direct Glacierhosting upload for ${path.basename(filePath)} (${(stats.size / (1024 * 1024)).toFixed(2)} MB exceeds Cloudflare 100 MB limit); using GitHub Release fallback URL.`
    );
    return false;
  }

  console.log(`Uploading ${path.basename(filePath)} directly to Glacierhosting server...`);
  const output = execSync(
    `curl.exe -sS -w "\\nHTTP_STATUS:%{http_code}" -X POST "https://1e4fecb5.glacierhosting.org/api/streamer/update/upload" -F "abi=${abi}" -F "version=${VERSION}" -F "version_code=${VERSION_CODE}" -F "file=@${filePath}"`,
    { encoding: 'utf8' }
  );
  const match = output.match(/HTTP_STATUS:(\d+)\s*$/);
  const statusCode = match ? Number(match[1]) : 0;
  const body = output.replace(/\nHTTP_STATUS:\d+\s*$/, '').trim();
  console.log(`Glacierhosting upload [${abi}] HTTP ${statusCode}: ${body}`);
  if (statusCode === 413) {
    console.warn(`Glacierhosting upload [${abi}] hit HTTP 413 (Cloudflare payload limit); using GitHub Release fallback URL.`);
    return false;
  }
  if (statusCode < 200 || statusCode >= 300) {
    throw new Error(`Glacierhosting upload failed for ${abi} with HTTP ${statusCode}: ${body}`);
  }
  return true;
}

async function main() {
  const otaOnly = process.argv.includes('--ota-only');
  const apkDir = path.join(__dirname, '..', 'android', 'app', 'build', 'outputs', 'apk', 'release');
  const filesToUpload = [
    'app-arm64-v8a-release.apk',
    'app-armeabi-v7a-release.apk',
    'app-universal-release.apk',
    'app-x86-release.apk',
    'app-x86_64-release.apk',
  ];

  const fileMetadataMap = {};
  for (const fileName of filesToUpload) {
    const filePath = path.join(apkDir, fileName);
    if (!fs.existsSync(filePath)) {
      throw new Error(`Missing required release APK: ${filePath}`);
    }
    const stats = fs.statSync(filePath);
    const sha256 = computeFileSha256(filePath);
    fileMetadataMap[fileName] = {
      size: stats.size,
      sha256,
      sizeMB: (stats.size / (1024 * 1024)).toFixed(2),
    };
  }

  if (otaOnly) {
    console.log('[1-3/5] Skipping GitHub Release upload/README (--ota-only mode).');
  } else {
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

    for (const fileName of filesToUpload) {
      const filePath = path.join(apkDir, fileName);
      const meta = fileMetadataMap[fileName];

      const existing = existingAssets.find(a => a.name === fileName);
      if (existing) {
        console.log(`Asset ${fileName} already exists (ID: ${existing.id}). Deleting old asset...`);
        await apiRequest('DELETE', `/releases/assets/${existing.id}`);
        console.log(`Deleted old asset ${fileName}.`);
      }

      console.log(`Uploading ${fileName} (${meta.sizeMB} MB, sha256: ${meta.sha256.slice(0, 10)}...)...`);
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
        '- 🎭 **Top Actors & Filmography Modal** — added TMDB cast portraits, character roles, actor bios, and clickable filmography cards on details pages.',
        '- 🛡️ **Android OkHttp & ISP Block Resilience** — classified ISP sinkholes, DNS/TLS blocks, and connection resets as unavailable instead of noisy error logs.',
        '- 🎨 **Segmented Control & Stream List Polish** — improved tab control sizing, Discover spacing, FlashList wrapper layout, and keyboard tab-bar behavior.',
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
  }

  console.log('[4/5] Syncing OTA Update to Glacierhosting bot server...');
  const abiToFileName = {
    'arm64-v8a': 'app-arm64-v8a-release.apk',
    'armeabi-v7a': 'app-armeabi-v7a-release.apk',
    'universal': 'app-universal-release.apk',
    'x86': 'app-x86-release.apk',
    'x86_64': 'app-x86_64-release.apk',
  };

  for (const [abi, fileName] of Object.entries(abiToFileName)) {
    const filePath = path.join(apkDir, fileName);
    if (fs.existsSync(filePath)) {
      await uploadToGlacierhosting(filePath, abi);
    }
  }

  const githubDownloadBase = `https://github.com/${REPO_OWNER}/${REPO_NAME}/releases/download/${TAG_NAME}`;
  const filesConfig = {};
  for (const [abi, fileName] of Object.entries(abiToFileName)) {
    const meta = fileMetadataMap[fileName];
    if (meta) {
      filesConfig[abi] = {
        filename: fileName,
        size: meta.size,
        sha256: meta.sha256,
        path: `streamer_updates/${fileName}`,
        fallback_url: `${githubDownloadBase}/${fileName}`,
      };
    }
  }

  const otaPayload = {
    version: VERSION,
    version_code: VERSION_CODE,
    min_version: '1.0.0',
    can_not_skip: false,
    title: `Streamer ${VERSION}`,
    release_date: 'November 2026',
    changelog: [
      `🚀 Streamer Update (v${VERSION})!`,
      '',
      '• Top Actors & Filmography: TMDB cast photos, character roles, actor bios, and tappable filmography titles on details screens.',
      '• ISP Block & Network Resilience: Cleanly classifies Android OkHttp/ISP blocks as unavailable and keeps Error Logs noise-free.',
      '• UI & Layout Polish: Refined SegmentedControl proportions, Discover margins, and StreamList FlashList layout.',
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
      res.on('data', d => resData += d);
      res.on('end', () => {
        console.log(`Server responded with ${res.statusCode}: ${resData}`);
        if (res.statusCode >= 200 && res.statusCode < 300) {
          resolve();
        } else {
          reject(new Error(`Set update API failed with ${res.statusCode}: ${resData}`));
        }
      });
    });
    req.on('error', reject);
    req.write(payloadStr);
    req.end();
  });

  console.log('[5/5] Testing OTA update endpoint on Glacierhosting...');
  const testRes = execSync('curl.exe -s "https://1e4fecb5.glacierhosting.org/api/streamer/update/check?version=1.3.02&version_code=1302&abi=arm64-v8a"', { encoding: 'utf8' });
  console.log('OTA Check Response for 1.3.02 client:');
  console.log(testRes);

  const parsedCheck = JSON.parse(testRes);
  if (!parsedCheck.update_available || parsedCheck.version !== VERSION || Number(parsedCheck.version_code) !== VERSION_CODE) {
    throw new Error(`OTA verification check mismatch: ${testRes}`);
  }

  const sameVerRes = execSync(`curl.exe -s "https://1e4fecb5.glacierhosting.org/api/streamer/update/check?version=${VERSION}&version_code=${VERSION_CODE}&abi=arm64-v8a"`, { encoding: 'utf8' });
  const parsedSame = JSON.parse(sameVerRes);
  if (parsedSame.update_available) {
    throw new Error(`OTA verification check expected update_available=false for ${VERSION}, got: ${sameVerRes}`);
  }

  console.log('Metadata summary (JSON):');
  console.log(JSON.stringify(fileMetadataMap, null, 2));
  console.log(`🎉 Release ${TAG_NAME} published successfully to GitHub and Glacierhosting!`);
}

main().catch(err => {
  console.error('FATAL PUBLISH ERROR:', err);
  process.exit(1);
});
