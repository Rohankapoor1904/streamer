const https = require('https');
const fs = require('fs');
const path = require('path');

const botConfigFile = 'D:\\bot\\data\\streamer_update.json';
let payload;

if (fs.existsSync(botConfigFile)) {
  payload = JSON.parse(fs.readFileSync(botConfigFile, 'utf8'));
} else {
  console.error('Bot config file not found at:', botConfigFile);
  process.exit(1);
}

// Clean markdown bold stars from changelog
const cleanedChangelog = payload.changelog.replace(/\*\*/g, '');
payload.changelog = cleanedChangelog;

// Save to local bot data
fs.writeFileSync(botConfigFile, JSON.stringify(payload, null, 2), 'utf8');
console.log('Updated local file:', botConfigFile);

// Push to Glacierhosting live endpoint
const payloadStr = JSON.stringify(payload);
const req = https.request({
  hostname: '1e4fecb5.glacierhosting.org',
  port: 443,
  path: '/api/streamer/update/set',
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'Content-Length': Buffer.byteLength(payloadStr),
    'User-Agent': 'OTA-Stars-Fixer',
  },
}, (res) => {
  let body = '';
  res.on('data', chunk => body += chunk);
  res.on('end', () => {
    console.log('Glacierhosting live endpoint updated successfully! (Status:', res.statusCode + ')');
    console.log('Response:', body);
  });
});

req.on('error', (err) => {
  console.error('Error updating live endpoint:', err.message);
});

req.write(payloadStr);
req.end();
