// One-off helper (Session 72): sync the public streamer-releases README to v1.2.42.
// Usage: node scripts/update_releases_readme.js <dir-with-readme-files>
const fs = require('fs');
const path = require('path');

const dir = process.argv[2];
if (!dir) {
  console.error('Usage: node scripts/update_releases_readme.js <dir>');
  process.exit(1);
}

let md = fs.readFileSync(path.join(dir, 'releases_readme.md'), 'utf8');
md = md.replace('## 📥 Downloads (Latest Stable v1.0.0)', '## 📥 Downloads (Latest Stable v1.2.42)');
md = md.split('releases/download/v1.0.0/').join('releases/download/v1.2.42/');

const whatsNew = [
  '---',
  '',
  "## 🆕 What's New in v1.2.42",
  '',
  '- 🧩 **Curated Default Addons** — fresh installs ship with exactly MediaFusion, Comet, Peerflix & EasyNews (old preset clutter auto-cleaned on update; your own addons are kept).',
  '- ⚡ **Auto Stream Resolution** — streams start loading automatically from the top matched providers, no tapping needed.',
  '- 🔁 **Alt-Post Retry** — dead provider pages auto-fall-back to the next best matched post, dramatically fewer "No Streams Found" errors.',
  '- 🗣️ **Language Labels** — stream cards show readable audio languages (English • Hindi • Multi Audio…).',
  '- ✨ **UI Polish** — soft card entrance animations, snappier screen transitions, inline tap-to-retry states.',
  '',
  '---',
].join('\n');

md = md.replace('---\n\n## 🌟 Key Highlights & Exclusive Capabilities', whatsNew + '\n\n## 🌟 Key Highlights & Exclusive Capabilities');
fs.writeFileSync(path.join(dir, 'releases_readme_new.md'), md);
console.log('updated. v1.0.0 refs left:', (md.match(/v1\.0\.0/g) || []).length, '| v1.2.42 refs:', (md.match(/v1\.2\.42/g) || []).length);
