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

// 3. Patch rn-bridge.h to declare rn_register_bridge_module
const bridgeHeaderPath = path.resolve(__dirname, '../node_modules/nodejs-mobile-react-native/android/src/main/cpp/rn-bridge.h');
if (fs.existsSync(bridgeHeaderPath)) {
    let content = normalizeLF(fs.readFileSync(bridgeHeaderPath, 'utf8'));
    if (!content.includes('rn_register_bridge_module')) {
        content = content.replace('#endif', 'extern "C" void rn_register_bridge_module(void);\n\n#endif');
        fs.writeFileSync(bridgeHeaderPath, content, 'utf8');
        console.log('Successfully patched rn-bridge.h to declare rn_register_bridge_module');
    } else if (!content.includes('extern "C" void rn_register_bridge_module')) {
        content = content.replace('void rn_register_bridge_module(void);', 'extern "C" void rn_register_bridge_module(void);');
        fs.writeFileSync(bridgeHeaderPath, content, 'utf8');
        console.log('Successfully updated rn-bridge.h with extern "C" linkage');
    } else {
        console.log('rn-bridge.h already patched');
    }
}

// 4. Patch rn-bridge.cpp to register the linked module with napi_module_register
const bridgeCppPath = path.resolve(__dirname, '../node_modules/nodejs-mobile-react-native/android/src/main/cpp/rn-bridge.cpp');
if (fs.existsSync(bridgeCppPath)) {
    let content = normalizeLF(fs.readFileSync(bridgeCppPath, 'utf8'));
    if (!content.includes('rn_register_bridge_module')) {
        const target = 'NAPI_MODULE_X(rn_bridge, Init, NULL, NM_F_LINKED)';
        const replacement = `NAPI_MODULE(rn_bridge, Init)

extern "C" void rn_register_bridge_module(void) {
    static bool is_registered = false;
    if (is_registered) return;
    is_registered = true;

    static napi_module _rn_bridge_module = {
        NAPI_MODULE_VERSION,
        NM_F_LINKED,
        __FILE__,
        Init,
        "rn_bridge",
        NULL,
        {0},
    };
    napi_module_register(&_rn_bridge_module);
}

static void _auto_register_rn_bridge(void) __attribute__((constructor));
static void _auto_register_rn_bridge(void) {
    rn_register_bridge_module();
}`;
        if (content.includes(target)) {
            content = content.replace(target, replacement);
            fs.writeFileSync(bridgeCppPath, content, 'utf8');
            console.log('Successfully patched rn-bridge.cpp for linked module registration');
        }
    } else {
        console.log('rn-bridge.cpp already patched');
    }
}

// 5. Patch native-lib.cpp to explicitly invoke rn_register_bridge_module before node::Start
const nativeLibPath = path.resolve(__dirname, '../node_modules/nodejs-mobile-react-native/android/src/main/cpp/native-lib.cpp');
if (fs.existsSync(nativeLibPath)) {
    let content = normalizeLF(fs.readFileSync(nativeLibPath, 'utf8'));
    if (!content.includes('rn_register_bridge_module()')) {
        const target = 'return jint(callintoNode(argument_count,argv));';
        const replacement = 'rn_register_bridge_module();\n\n    return jint(callintoNode(argument_count,argv));';
        if (content.includes(target)) {
            content = content.replace(target, replacement);
            fs.writeFileSync(nativeLibPath, content, 'utf8');
            console.log('Successfully patched native-lib.cpp to invoke rn_register_bridge_module');
        }
    } else {
        console.log('native-lib.cpp already patched');
    }
}
