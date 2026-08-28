const fs = require('fs');
const path = require('path');
const os = require('os');

const srcPath = path.join(__dirname, '..', 'src', 'utils', 'addons.js');
if (!fs.existsSync(srcPath)) {
    console.error('addons.js not found at', srcPath);
    process.exit(2);
}

let src = fs.readFileSync(srcPath, 'utf8');

// Replace the ES import for AsyncStorage with a simple stub for Node tests
src = src.replace(/import\s+AsyncStorage\s+from\s+['"]@react-native-async-storage\/async-storage['"];?\s*/g,
    "const AsyncStorage = { getItem: async () => null, setItem: async () => null };\n");

// Replace `export const` with `const` so we can use CommonJS exports
src = src.replace(/export\s+const\s+/g, 'const ');

// Ensure helper functions that rely on browser APIs are guarded (fetch exists in Node 18+)

// Append module.exports to expose the symbols we need
src += '\nmodule.exports = { INBUILT_DEFAULT_ADDON, getInbuiltAddons, searchAllAddons, fetchStreamsFromAddon };\n';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'adm-test-'));
const tmpFile = path.join(tmpDir, 'addons.cjs');
fs.writeFileSync(tmpFile, src, 'utf8');

console.log('Wrote temporary module to', tmpFile);

try {
    const mods = require(tmpFile);
    (async () => {
        const inbuilt = mods.getInbuiltAddons()[0];
        console.log('Calling resolver for inbuilt addon:', inbuilt.name);
        const streams = await inbuilt.resolver({ type: 'movie', id: 'tt1234567', season: null, episode: null, gatewayIp: '127.0.0.1' });
        console.log('Resolver returned', (streams || []).length, 'streams');
        streams.forEach((s, i) => {
            console.log(`--- Stream ${i + 1} ---`);
            console.log('title:', s.title);
            console.log('url:', s.url);
            console.log('isTorrent:', !!s.isTorrent);
            if (s.isTorrent) console.log('infoHash:', s.infoHash || '(none)');
        });
    })();
} catch (err) {
    console.error('Error loading temporary module:', err);
    process.exit(3);
}
