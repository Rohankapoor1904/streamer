// One-off helper (Session 73): sync the public streamer-releases README to v1.2.43.
// Usage: node scripts/update_releases_readme.js <dir-with-readme-files>
const fs = require('fs');
const path = require('path');

const dir = process.argv[2];
if (!dir) {
  console.error('Usage: node scripts/update_releases_readme.js <dir>');
  process.exit(1);
}

let md = fs.readFileSync(path.join(dir, 'releases_readme_143.md'), 'utf8');

md = md.replace('## 📥 Downloads (Latest Stable v1.2.42)', '## 📥 Downloads (Latest Stable v1.2.43)');
md = md.split('releases/download/v1.2.42/').join('releases/download/v1.2.43/');

const whatsNew = [
  '---',
  '',
  "## 🆕 What's New in v1.2.43",
  '',
  '- 🧩 **Fully Manual Addons** — no Stremio addon auto-installs anymore. Out of the box: the built-in Streamer aggregator + preset scraper providers only. Old preset addons are cleanly removed on update (your own additions are kept).',
  '- ⭐ **Recommended Addons** — one-tap install list on the Addons screen: MediaFusion, Comet, Peerflix & EasyNews. Add only what you want, whenever you want.',
  '- 🔁 *(from v1.2.42)* Auto stream resolution from top matched providers, alt-post retry, and readable language labels on every stream card.',
  '',
  '---',
].join('\n');

// Replace the whole v1.2.42 What's New block (between its '---' fences) with the new one.
const startMarker = "## 🆕 What's New in v1.2.42";
const startIndex = md.indexOf('---\n\n' + startMarker);
if (startIndex === -1) {
  console.error('What\'s New v1.2.42 block not found — leaving section unchanged');
} else {
  const after = md.slice(startIndex);
  const endRel = after.indexOf('\n\n---', ('---\n\n' + startMarker).length);
  const end = endRel === -1 ? after.length : startIndex + endRel;
  md = md.slice(0, startIndex) + whatsNew + md.slice(end);
}

fs.writeFileSync(path.join(dir, 'releases_readme_143_new.md'), md);
console.log('updated. v1.2.42 refs left:', (md.match(/v1\.2\.42/g) || []).length, '| v1.2.43 refs:', (md.match(/v1\.2\.43/g) || []).length);
