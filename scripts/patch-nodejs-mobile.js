const fs = require('fs');
const path = require('path');

function normalizeLF(str) {
    return str.replace(/\r\n/g, '\n');
}

// 1. Patch CMakeLists.txt to add 16KB page-size alignment options
const cmakePath = path.resolve(__dirname, '../node_modules/nodejs-mobile-react-native/android/CMakeLists.txt');
if (fs.existsSync(cmakePath)) {
    let content = normalizeLF(fs.readFileSync(cmakePath, 'utf8'));
    const linkOptions = 'target_link_options( nodejs-mobile-react-native-native-lib PRIVATE\n                     "-Wl,-z,max-page-size=16384"\n                     "-Wl,-z,common-page-size=16384" )\n';
    if (!content.includes('max-page-size=16384')) {
        content = content.trimEnd() + '\n\n' + linkOptions;
        fs.writeFileSync(cmakePath, content, 'utf8');
        console.log('Successfully patched nodejs-mobile-react-native CMakeLists.txt with 16KB alignment flags');
    } else {
        console.log('nodejs-mobile-react-native CMakeLists.txt already patched for 16KB alignment');
    }
}

// 2. Patch build.gradle for Android flexible page sizes
const gradlePath = path.resolve(__dirname, '../node_modules/nodejs-mobile-react-native/android/build.gradle');
if (fs.existsSync(gradlePath)) {
    let content = normalizeLF(fs.readFileSync(gradlePath, 'utf8'));
    if (!content.includes('ANDROID_SUPPORT_FLEXIBLE_PAGE_SIZES')) {
        const target = 'cppFlags ""';
        const replacement = 'cppFlags ""\n                arguments "-DANDROID_SUPPORT_FLEXIBLE_PAGE_SIZES=ON"';
        if (content.includes(target)) {
            content = content.replace(target, replacement);
            fs.writeFileSync(gradlePath, content, 'utf8');
            console.log('Successfully patched nodejs-mobile-react-native build.gradle with flexible page sizes');
        }
    } else {
        console.log('nodejs-mobile-react-native build.gradle already patched for flexible page sizes');
    }
}
