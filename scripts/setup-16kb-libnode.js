const fs = require('fs');
const path = require('path');
const https = require('https');
const { execSync } = require('child_process');

const ZIP_URL = 'https://github.com/capawesome-team/nodejs-mobile/releases/download/v18.20.4-capawesome.1/nodejs-mobile-v18.20.4-capawesome.1-android.zip';
const TARGET_DIR = path.resolve(__dirname, '../node_modules/nodejs-mobile-react-native/android/libnode');
const MARKER_FILE = path.join(TARGET_DIR, '.16kb_aligned_v18_20_4');
const CACHE_DIR = path.resolve(__dirname, '../.gradle/16kb-cache');
const CACHE_ZIP = path.join(CACHE_DIR, 'nodejs-mobile-v18.20.4-capawesome.1-android.zip');

if (fs.existsSync(MARKER_FILE)) {
    console.log('[setup-16kb-libnode] 16KB-aligned libnode already installed.');
    process.exit(0);
}

if (!fs.existsSync(TARGET_DIR)) {
    console.log('[setup-16kb-libnode] Target libnode directory not found, skipping.');
    process.exit(0);
}

if (!fs.existsSync(CACHE_DIR)) {
    fs.mkdirSync(CACHE_DIR, { recursive: true });
}

function downloadFile(url, dest) {
    return new Promise((resolve, reject) => {
        const file = fs.createWriteStream(dest);
        const request = (targetUrl) => {
            https.get(targetUrl, (response) => {
                if (response.statusCode >= 300 && response.statusCode < 400 && response.headers.location) {
                    return request(response.headers.location);
                }
                if (response.statusCode !== 200) {
                    file.close();
                    fs.unlinkSync(dest);
                    return reject(new Error(`Download failed with HTTP ${response.statusCode}`));
                }
                response.pipe(file);
                file.on('finish', () => {
                    file.close(resolve);
                });
            }).on('error', (err) => {
                file.close();
                try { fs.unlinkSync(dest); } catch (_) {}
                reject(err);
            });
        };
        request(url);
    });
}

async function run() {
    try {
        if (!fs.existsSync(CACHE_ZIP) || fs.statSync(CACHE_ZIP).size < 1000000) {
            console.log(`[setup-16kb-libnode] Downloading 16KB-aligned Node.js mobile runtime from GitHub...`);
            await downloadFile(ZIP_URL, CACHE_ZIP);
            console.log(`[setup-16kb-libnode] Download complete.`);
        } else {
            console.log(`[setup-16kb-libnode] Using cached archive from ${CACHE_ZIP}`);
        }

        const extractTemp = path.join(CACHE_DIR, 'extracted');
        if (fs.existsSync(extractTemp)) {
            fs.rmSync(extractTemp, { recursive: true, force: true });
        }
        fs.mkdirSync(extractTemp, { recursive: true });

        console.log(`[setup-16kb-libnode] Extracting binaries...`);
        if (process.platform === 'win32') {
            execSync(`powershell -NoProfile -Command "Expand-Archive -Path '${CACHE_ZIP}' -DestinationPath '${extractTemp}' -Force"`);
        } else {
            execSync(`unzip -q -o "${CACHE_ZIP}" -d "${extractTemp}"`);
        }

        // Copy arm64-v8a, armeabi-v7a, x86_64 binaries and headers
        const abis = ['arm64-v8a', 'armeabi-v7a', 'x86_64'];
        for (const abi of abis) {
            const srcLib = path.join(extractTemp, 'bin', abi, 'libnode.so');
            const destLib = path.join(TARGET_DIR, 'bin', abi, 'libnode.so');
            if (fs.existsSync(srcLib)) {
                fs.copyFileSync(srcLib, destLib);
                console.log(`[setup-16kb-libnode] Updated ${abi}/libnode.so to 16KB-aligned build`);
            }
        }

        const srcInclude = path.join(extractTemp, 'include', 'node');
        const destInclude = path.join(TARGET_DIR, 'include', 'node');
        if (fs.existsSync(srcInclude)) {
            if (process.platform === 'win32') {
                execSync(`powershell -NoProfile -Command "Copy-Item -Path '${srcInclude}\\*' -Destination '${destInclude}' -Recurse -Force"`);
            } else {
                execSync(`cp -rf "${srcInclude}/"* "${destInclude}/"`);
            }
            console.log(`[setup-16kb-libnode] Updated node C++ headers`);
        }

        fs.writeFileSync(MARKER_FILE, '16KB_ALIGNED_v18.20.4\n', 'utf8');
        try { fs.rmSync(extractTemp, { recursive: true, force: true }); } catch (_) {}
        console.log('[setup-16kb-libnode] Successfully installed 16KB-aligned libnode binaries.');
    } catch (err) {
        console.warn('[setup-16kb-libnode] Failed to setup 16KB libnode:', err?.message || err);
    }
}

run();
