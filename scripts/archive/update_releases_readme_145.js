// One-off helper (Session 75): sync the public streamer-releases README to v1.2.45.
// Usage: node scripts/update_releases_readme_145.js <dir-with-readme-files>
const fs = require('fs');
const path = require('path');

const dir = process.argv[2];
if (!dir) {
  console.error('Usage: node scripts/update_releases_readme_145.js <dir>');
  process.exit(1);
}

let md = fs.readFileSync(path.join(dir, 'releases_readme_145.md'), 'utf8');

md = md.replace('## 📥 Downloads (Latest Stable v1.2.43)', '## 📥 Downloads (Latest Stable v1.2.45)');
md = md.split('releases/download/v1.2.43/').join('releases/download/v1.2.45/');

const whatsNew = [
  '---',
  '',
  "## 🆕 What's New in v1.2.45",
  '',
  '- 🎬 **Player Interface Modernization** — icon-first glass control dock, accent-glow play button, cinematic error card, live torrent telemetry on the loading screen.',
  '- 🔁 **Player Fixes** — torrent streams now switch properly from the in-player server list (with position carry-over), 8-second auto-next episode countdown, instant gateway session cleanup on switch.',
  '- 🧩 *(from v1.2.43)* Fully manual addons with a one-tap Recommended list; scrapers stay preset.',
  '',
  '---',
].join('\n');

const startMarker = "## 🆕 What's New in v1.2.43";
const startIndex = md.indexOf('---\n\n' + startMarker);
if (startIndex === -1) {
  console.error("What's New v1.2.43 block not found — leaving section unchanged");
} else {
  const after = md.slice(startIndex);
  const endRel = after.indexOf('\n\n---', ('---\n\n' + startMarker).length);
  const end = endRel === -1 ? after.length : startIndex + endRel;
  md = md.slice(0, startIndex) + whatsNew + md.slice(end);
}

// Collapse any accidental double dividers before the Key Highlights section.
md = md.split('---\n\n---\n\n## 🌟 Key Highlights').join('---\n\n## 🌟 Key Highlights');

fs.writeFileSync(path.join(dir, 'releases_readme_145_new.md'), md);
console.log('updated. v1.2.43 refs left:', (md.match(/v1\.2\.43/g) || []).length, '| v1.2.45 refs:', (md.match(/v1\.2\.45/g) || []).length);
