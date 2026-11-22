const https = require('https');
const fs = require('fs');
const path = require('path');

const TAG = 'v1.2.93';
const GITHUB_BASE = 'https://github.com/Rohankapoor1904/streamer-releases/releases/download/' + TAG;

const payload = {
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
  download_url: GITHUB_BASE + '/app-arm64-v8a-release.apk',
  direct_download_url: GITHUB_BASE + '/app-arm64-v8a-release.apk',
  github_url: 'https://github.com/Rohankapoor1904/streamer-releases/releases/latest',
  files: {
    'arm64-v8a': {
      filename: 'app-arm64-v8a-release.apk',
      size: 72813871,
      sha256: '9b464f24b05cc41ca02cf715e363eb83e017f20aadab5b97e8857ce676896212',
      path: 'streamer_updates/app-arm64-v8a-release.apk',
      fallback_url: GITHUB_BASE + '/app-arm64-v8a-release.apk'
    },
    'armeabi-v7a': {
      filename: 'app-armeabi-v7a-release.apk',
      size: 78024369,
      sha256: '9496bf7b0c3d9cd2c4774649eaa4e7dd0aeca376594d808b8e0c2fb8ea3c4621',
      path: 'streamer_updates/app-armeabi-v7a-release.apk',
      fallback_url: GITHUB_BASE + '/app-armeabi-v7a-release.apk'
    },
    'universal': {
      filename: 'app-universal-release.apk',
      size: 229167635,
      sha256: 'a2d12105e0ef27dc5384fb2f3fe1149143200e70e2b1d601242325ccf0510dc1',
      path: 'streamer_updates/app-universal-release.apk',
      fallback_url: GITHUB_BASE + '/app-universal-release.apk'
    },
    'x86': {
      filename: 'app-x86-release.apk',
      size: 69376139,
      sha256: '889cd4dadd3a5259cff67f1d3a3114a00d0aa44ce45bde5ceac44f3738a9010f',
      path: 'streamer_updates/app-x86-release.apk',
      fallback_url: GITHUB_BASE + '/app-x86-release.apk'
    },
    'x86_64': {
      filename: 'app-x86_64-release.apk',
      size: 76140667,
      sha256: '75b154a90289559481f4a1370dafe594c400648170423ab9a96fa689fd714b62',
      path: 'streamer_updates/app-x86_64-release.apk',
      fallback_url: GITHUB_BASE + '/app-x86_64-release.apk'
    }
  }
};

// Also save to D:\bot\data\streamer_update.json
const botConfigFile = 'D:\\bot\\data\\streamer_update.json';
if (fs.existsSync(path.dirname(botConfigFile))) {
  fs.writeFileSync(botConfigFile, JSON.stringify(payload, null, 2), 'utf8');
  console.log('Updated local', botConfigFile);
}

const payloadStr = JSON.stringify(payload);
const req = https.request({
  hostname: '1e4fecb5.glacierhosting.org',
  port: 443,
  path: '/api/streamer/update/set',
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'Content-Length': Buffer.byteLength(payloadStr),
    'User-Agent': 'Node-Fixer'
  }
}, (res) => {
  let body = '';
  res.on('data', chunk => body += chunk);
  res.on('end', () => {
    console.log('Status:', res.statusCode);
    console.log('Response:', body);
  });
});

req.on('error', console.error);
req.write(payloadStr);
req.end();
