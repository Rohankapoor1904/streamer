#!/usr/bin/env node
/**
 * Unified release publisher (replaces scripts/archive/publish_release_v*.js).
 *
 * Usage:
 *   set GITHUB_TOKEN=ghp_xxx            (PowerShell: $env:GITHUB_TOKEN="ghp_xxx")
 *   node scripts/publish_release.js              # full publish
 *   node scripts/publish_release.js --ota-only   # skip GitHub release, only OTA
 *   node scripts/publish_release.js --dry-run    # compute metadata, no network
 *
 * Version comes from app.json (expo.version / expo.android.versionCode).
 * Release notes come from release-notes/v<version>.md:
 *   line 1: "# <release title>"
 *   top-level "- " bullets are reused for the OTA changelog and README.
 *
 * Required: UPDATE_ADMIN_TOKEN — the bot server's DASHBOARD_ADMIN_TOKEN
 * (D:\bot\.env). Sent as "Authorization: Bearer <token>"; the server rejects
 * /api/streamer/update/upload and /set without it (HTTP 401).
 *
 * Security: the token is read ONLY from the environment. Older scripts scraped
 * it from git remote URLs and AI-assistant transcript logs — never do that.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const https = require('https');
const { execFileSync } = require('child_process');

const repoDir = path.resolve(__dirname, '..');
const args = new Set(process.argv.slice(2));
const DRY_RUN = args.has('--dry-run');
const OTA_ONLY = args.has('--ota-only');

const REPO_OWNER = 'Rohankapoor1904';
const REPO_NAME = 'streamer-releases';
const OTA_HOST = 'b5cf2c80.glacierhosting.org';
const OTA_BASE = `https://${OTA_HOST}/api/streamer/update`;
const MAX_DIRECT_UPLOAD_BYTES = 95 * 1024 * 1024; // Cloudflare 100 MB limit
const CURL = process.platform === 'win32' ? 'curl.exe' : 'curl';

const fail = (msg) => {
  console.error(`ERROR: ${msg}`);
  process.exit(1);
};

// ─── Version ──────────────────────────────────────────────────────────────────
const appJson = JSON.parse(fs.readFileSync(path.join(repoDir, 'app.json'), 'utf8'));
const pkgJson = JSON.parse(fs.readFileSync(path.join(repoDir, 'package.json'), 'utf8'));
const VERSION = appJson?.expo?.version;
const VERSION_CODE = Number(appJson?.expo?.android?.versionCode);
if (!VERSION || !VERSION_CODE) fail('app.json is missing expo.version or expo.android.versionCode');
if (pkgJson.version !== VERSION) fail(`package.json version (${pkgJson.version}) != app.json version (${VERSION})`);
const TAG_NAME = `v${VERSION}`;

// ─── Release notes ────────────────────────────────────────────────────────────
const notesPath = path.join(repoDir, 'release-notes', `${TAG_NAME}.md`);
if (!fs.existsSync(notesPath)) {
  fail(`Missing release notes: ${path.relative(repoDir, notesPath)} (copy release-notes/TEMPLATE.md)`);
}
const notesRaw = fs.readFileSync(notesPath, 'utf8').replace(/\r\n/g, '\n').trim();
const [firstLine, ...restLines] = notesRaw.split('\n');
const TITLE = firstLine.replace(/^#\s*/, '').trim() || `ADM Streamer ${TAG_NAME}`;
const NOTES_BODY = restLines.join('\n').trim();
const topBullets = restLines
  .filter((l) => /^- /.test(l))
  .map((l) => l.replace(/^- /, '').trim());
const stripMd = (s) => s.replace(/\*\*|__|`/g, '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1');

const RELEASE_NAME = `⚡ ADM Streamer ${TAG_NAME} — ${TITLE}`;
const RELEASE_BODY = `## ${RELEASE_NAME}

${NOTES_BODY}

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

// ─── Tokens ───────────────────────────────────────────────────────────────────
const GITHUB_TOKEN = process.env.GITHUB_TOKEN || '';
const UPDATE_ADMIN_TOKEN = process.env.UPDATE_ADMIN_TOKEN || '';
if (!DRY_RUN && !OTA_ONLY && !GITHUB_TOKEN) fail('Set the GITHUB_TOKEN environment variable');
if (!DRY_RUN && !UPDATE_ADMIN_TOKEN) {
  fail('Set UPDATE_ADMIN_TOKEN to the bot server DASHBOARD_ADMIN_TOKEN (OTA upload/set now require it)');
}

// ─── Helpers ──────────────────────────────────────────────────────────────────
function hashFile(filePath) {
  return new Promise((resolve, reject) => {
    const md5 = crypto.createHash('md5');
    const sha256 = crypto.createHash('sha256');
    fs.createReadStream(filePath)
      .on('data', (chunk) => { md5.update(chunk); sha256.update(chunk); })
      .on('error', reject)
      .on('end', () => resolve({ md5: md5.digest('hex'), sha256: sha256.digest('hex') }));
  });
}

function request(urlString, { method = 'GET', headers = {}, body = null } = {}) {
  return new Promise((resolve, reject) => {
    const req = https.request(new URL(urlString), { method, headers }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let json = null;
        try { json = JSON.parse(text); } catch (_) { /* non-JSON body */ }
        if (res.statusCode >= 200 && res.statusCode < 300) resolve(json ?? text);
        else reject(new Error(`HTTP ${res.statusCode} ${method} ${urlString}: ${(json && json.message) || text}`));
      });
    });
    req.on('error', reject);
    if (body && typeof body.pipe === 'function') body.pipe(req);
    else { if (body) req.write(body); req.end(); }
  });
}

function github(method, endpoint, body) {
  const url = endpoint.startsWith('http') ? endpoint : `https://api.github.com/repos/${REPO_OWNER}/${REPO_NAME}${endpoint}`;
  const headers = {
    'User-Agent': 'ADM-Release-Publisher',
    Authorization: `token ${GITHUB_TOKEN}`,
    Accept: 'application/vnd.github.v3+json',
  };
  let payload = null;
  if (body) { payload = JSON.stringify(body); headers['Content-Type'] = 'application/json'; }
  return request(url, { method, headers, body: payload });
}

function uploadGithubAsset(uploadUrlTemplate, filePath, fileName) {
  const url = uploadUrlTemplate.replace(/\{(\?name,label|name)\}/, `?name=${encodeURIComponent(fileName)}`);
  return request(url, {
    method: 'POST',
    headers: {
      'User-Agent': 'ADM-Release-Publisher',
      Authorization: `token ${GITHUB_TOKEN}`,
      'Content-Type': 'application/vnd.android.package-archive',
      'Content-Length': fs.statSync(filePath).size,
    },
    body: fs.createReadStream(filePath),
  });
}

const SKIP_UPLOAD_ABIS = new Set(
  String(process.env.OTA_SKIP_ABIS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
);

function uploadToOtaServer(filePath, abi, meta) {
  if (SKIP_UPLOAD_ABIS.has(abi)) {
    console.log(`  skip direct upload for ${abi} (marked in OTA_SKIP_ABIS)`);
    return true;
  }
  if (meta.size >= MAX_DIRECT_UPLOAD_BYTES) {
    console.log(`  skip direct upload for ${abi} (${meta.sizeMB} MB > Cloudflare limit) — GitHub fallback URL is used`);
    return false;
  }
  // execFileSync with an argv array: no shell, so paths/values cannot inject commands.
  const baseArgs = [
    '--http1.1',
    '--speed-time', '45',
    '--speed-limit', '10240',
    '-sS',
    '-w', '\nHTTP_STATUS:%{http_code}',
    '-X', 'POST', `${OTA_BASE}/upload`,
    '-F', `abi=${abi}`, '-F', `version=${VERSION}`, '-F', `version_code=${VERSION_CODE}`,
    '-F', `md5=${meta.md5}`, '-F', `sha256=${meta.sha256}`, '-F', `file=@${filePath}`,
  ];
  if (UPDATE_ADMIN_TOKEN) baseArgs.unshift('-H', `Authorization: Bearer ${UPDATE_ADMIN_TOKEN}`);

  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const output = execFileSync(CURL, baseArgs, { encoding: 'utf8' });
      const status = Number((output.match(/HTTP_STATUS:(\d+)\s*$/) || [])[1] || 0);
      const body = output.replace(/\nHTTP_STATUS:\d+\s*$/, '').trim();
      console.log(`  OTA upload [${abi}] HTTP ${status}: ${body}`);
      if (status === 413) return false;
      if (status >= 200 && status < 300) return true;
      if (attempt < 3 && (status === 0 || status >= 500 || status === 408 || status === 429)) {
        console.warn(`  retrying ${abi} upload (attempt ${attempt + 1}/3) after HTTP ${status}...`);
        continue;
      }
      throw new Error(`OTA upload failed for ${abi} (HTTP ${status})`);
    } catch (err) {
      if (attempt < 3) {
        console.warn(`  retrying ${abi} upload (attempt ${attempt + 1}/3): ${err.message || err}`);
        continue;
      }
      throw err;
    }
  }
  return false;
}

// ─── Main ─────────────────────────────────────────────────────────────────────
const ABI_FILES = {
  'arm64-v8a': 'app-arm64-v8a-release.apk',
  'armeabi-v7a': 'app-armeabi-v7a-release.apk',
  universal: 'app-universal-release.apk',
  x86: 'app-x86-release.apk',
  x86_64: 'app-x86_64-release.apk',
};

async function main() {
  console.log(`Publishing ${TAG_NAME} (versionCode ${VERSION_CODE})${DRY_RUN ? ' [DRY RUN]' : ''}${OTA_ONLY ? ' [OTA ONLY]' : ''}`);
  const apkDir = path.join(repoDir, 'android', 'app', 'build', 'outputs', 'apk', 'release');

  const meta = {};
  for (const [abi, fileName] of Object.entries(ABI_FILES)) {
    const filePath = path.join(apkDir, fileName);
    if (!fs.existsSync(filePath)) fail(`Missing release APK: ${filePath}`);
    const size = fs.statSync(filePath).size;
    const hashes = await hashFile(filePath);
    meta[abi] = { fileName, filePath, size, sizeMB: (size / (1024 * 1024)).toFixed(2), ...hashes };
    console.log(`  ${fileName}: ${meta[abi].sizeMB} MB md5=${hashes.md5}`);
  }

  const githubDownloadBase = `https://github.com/${REPO_OWNER}/${REPO_NAME}/releases/download/${TAG_NAME}`;
  const files = {};
  for (const [abi, m] of Object.entries(meta)) {
    files[abi] = {
      filename: m.fileName,
      size: m.size,
      md5: m.md5,
      sha256: m.sha256,
      path: `streamer_updates/${m.fileName}`,
      fallback_url: `${githubDownloadBase}/${m.fileName}`,
    };
  }
  const otaPayload = {
    version: VERSION,
    version_code: VERSION_CODE,
    min_version: '1.0.0',
    can_not_skip: false,
    title: `Streamer ${VERSION}`,
    release_date: new Date().toLocaleDateString('en-US', { month: 'long', year: 'numeric' }),
    changelog: [`🚀 Streamer Update (v${VERSION})!`, '', ...topBullets.map((b) => `• ${stripMd(b)}`)].join('\n'),
    // Client rewrites ?abi= to the device ABI (see AppUpdateService.withAbiParam).
    download_url: `${OTA_BASE}/download?abi=arm64-v8a`,
    direct_download_url: `${OTA_BASE}/download?abi=arm64-v8a`,
    github_url: `https://github.com/${REPO_OWNER}/${REPO_NAME}/releases/latest`,
    files,
  };

  if (DRY_RUN) {
    console.log('\nRelease name:', RELEASE_NAME);
    console.log('\nOTA payload:\n', JSON.stringify(otaPayload, null, 2));
    return;
  }

  if (!OTA_ONLY) {
    console.log('[1/4] GitHub release');
    let release;
    try {
      release = await github('GET', `/releases/tags/${TAG_NAME}`);
      release = await github('PATCH', `/releases/${release.id}`, { tag_name: TAG_NAME, name: RELEASE_NAME, body: RELEASE_BODY });
    } catch (_) {
      release = await github('POST', '/releases', {
        tag_name: TAG_NAME, target_commitish: 'main', name: RELEASE_NAME, body: RELEASE_BODY, draft: false, prerelease: false,
      });
    }
    console.log('[2/4] Uploading APK assets');
    for (const m of Object.values(meta)) {
      const existing = (release.assets || []).find((a) => a.name === m.fileName);
      if (existing) await github('DELETE', `/releases/assets/${existing.id}`);
      await uploadGithubAsset(release.upload_url, m.filePath, m.fileName);
      console.log(`  uploaded ${m.fileName}`);
    }
    try {
      const fileRes = await github('GET', '/contents/README.md');
      let content = Buffer.from(fileRes.content, 'base64').toString('utf8');
      content = content.replace(/## 📥 Downloads \(Latest Stable [^)]+\)/, `## 📥 Downloads (Latest Stable ${TAG_NAME})`);
      content = content.replace(/releases\/download\/v[0-9.]+\//g, `releases/download/${TAG_NAME}/`);
      const whatsNew = ['---', '', `## 🆕 What's New in ${TAG_NAME}`, '', ...topBullets.map((b) => `- ${b}`), '', '---'].join('\n');
      const marker = "---\n\n## 🆕 What's New in";
      const start = content.indexOf(marker);
      if (start !== -1) {
        const after = content.slice(start);
        const endRel = after.indexOf('\n\n---', marker.length);
        content = content.slice(0, start) + whatsNew + (endRel === -1 ? '' : content.slice(start + endRel));
      } else {
        content = content.replace('---\n\n## 🌟 Key Highlights', `${whatsNew}\n\n## 🌟 Key Highlights`);
      }
      await github('PUT', '/contents/README.md', {
        message: `docs: update README for release ${TAG_NAME}`,
        content: Buffer.from(content, 'utf8').toString('base64'),
        sha: fileRes.sha,
      });
      console.log('  README updated');
    } catch (err) {
      console.warn('  README update skipped:', err.message);
    }
  }

  console.log('[3/4] OTA server upload + metadata');
  for (const [abi, m] of Object.entries(meta)) uploadToOtaServer(m.filePath, abi, m);

  const localBotConfig = 'D:\\bot\\data\\streamer_update.json';
  if (fs.existsSync(path.dirname(localBotConfig))) {
    fs.writeFileSync(localBotConfig, JSON.stringify(otaPayload, null, 2), 'utf8');
    console.log(`  wrote ${localBotConfig}`);
  }
  const payloadStr = JSON.stringify(otaPayload);
  await request(`${OTA_BASE}/set`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Content-Length': Buffer.byteLength(payloadStr),
      'User-Agent': 'ADM-Release-Publisher',
      ...(UPDATE_ADMIN_TOKEN ? { Authorization: `Bearer ${UPDATE_ADMIN_TOKEN}` } : {}),
    },
    body: payloadStr,
  });

  console.log('[4/4] Verifying OTA endpoint');
  const older = await request(`${OTA_BASE}/check?version=0.0.0&version_code=0&abi=armeabi-v7a`);
  if (!older?.update_available || older.version !== VERSION) throw new Error(`OTA check mismatch: ${JSON.stringify(older)}`);
  const same = await request(`${OTA_BASE}/check?version=${VERSION}&version_code=${VERSION_CODE}&abi=arm64-v8a`);
  if (same?.update_available) throw new Error(`OTA reports update for current version: ${JSON.stringify(same)}`);
  const v7 = older.files && older.files['armeabi-v7a'];
  if (!v7 || !v7.md5) console.warn('  WARN: server dropped files[abi].md5 — app falls back to size-only verification');

  console.log(`🎉 ${TAG_NAME} published.`);
}

main().catch((err) => {
  console.error('FATAL PUBLISH ERROR:', err.message || err);
  process.exit(1);
});
