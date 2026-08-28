const fs = require('fs');
const path = require('path');

// Helper to normalize content to LF line endings
function normalizeLF(str) {
    return str.replace(/\r\n/g, '\n');
}

// 1. Patch ReactVlcPlayerViewManager.java
const managerPath = path.resolve(__dirname, '../node_modules/react-native-vlc-media-player/android/src/main/java/com/yuanzhou/vlc/vlcplayer/ReactVlcPlayerViewManager.java');
if (fs.existsSync(managerPath)) {
    let content = normalizeLF(fs.readFileSync(managerPath, 'utf8'));
    const target = `    @ReactProp(name = PROP_SRC)
    public void setSrc(final ReactVlcPlayerView videoView, @Nullable ReadableMap src) {
        Context context = videoView.getContext().getApplicationContext();
        String uriString = src.hasKey(PROP_SRC_URI) ? src.getString(PROP_SRC_URI) : null;
        String extension = src.hasKey(PROP_SRC_TYPE) ? src.getString(PROP_SRC_TYPE) : null;
        boolean isNetStr = src.getBoolean(PROP_SRC_IS_NETWORK) ? src.getBoolean(PROP_SRC_IS_NETWORK) : false;
        boolean autoplay = src.getBoolean("autoplay") ? src.getBoolean("autoplay") : true;
        if (TextUtils.isEmpty(uriString)) {
            return;
        }
        videoView.setSrc(src);

    }`;

    const replacement = `    @ReactProp(name = PROP_SRC)
    public void setSrc(final ReactVlcPlayerView videoView, @Nullable ReadableMap src) {
        if (src == null) return;
        String uriString = src.hasKey(PROP_SRC_URI) ? src.getString(PROP_SRC_URI) : null;
        // Use hasKey() guards — getBoolean() throws NoSuchKeyException on missing keys in RN 0.71+
        boolean isNetStr = src.hasKey(PROP_SRC_IS_NETWORK) && src.getBoolean(PROP_SRC_IS_NETWORK);
        boolean autoplay = !src.hasKey("autoplay") || src.getBoolean("autoplay");
        if (TextUtils.isEmpty(uriString)) {
            return;
        }
        videoView.setSrc(src);
    }`;

    if (content.includes(target)) {
        content = content.replace(target, replacement);
        fs.writeFileSync(managerPath, content, 'utf8');
        console.log('Successfully patched ReactVlcPlayerViewManager.java');
    } else {
        console.log('ReactVlcPlayerViewManager.java already patched or target not found');
    }
} else {
    console.log(`ReactVlcPlayerViewManager.java not found at ${managerPath}`);
}

// 2. Patch ReactVlcPlayerView.java
const viewPath = path.resolve(__dirname, '../node_modules/react-native-vlc-media-player/android/src/main/java/com/yuanzhou/vlc/vlcplayer/ReactVlcPlayerView.java');
if (fs.existsSync(viewPath)) {
    let content = normalizeLF(fs.readFileSync(viewPath, 'utf8'));

    const target1 = `            if (initOptions != null) {
                ArrayList options = initOptions.toArrayList();
                for (int i = 0; i < options.size() - 1; i++) {
                    String option = (String) options.get(i);
                    cOptions.add(option);
                }
            }`;

    const replacement1 = `            if (initOptions != null) {
                ArrayList options = initOptions.toArrayList();
                // Fixed off-by-one: was size-1, which silently dropped the last option
                for (int i = 0; i < options.size(); i++) {
                    String option = (String) options.get(i);
                    cOptions.add(option);
                }
            }`;

    const target2 = `            if (mediaOptions != null) {
                ArrayList options = mediaOptions.toArrayList();
                for (int i = 0; i < options.size() - 1; i++) {
                    String option = (String) options.get(i);
                    m.addOption(option);
                }
            }`;

    const replacement2 = `            if (mediaOptions != null) {
                ArrayList options = mediaOptions.toArrayList();
                // Fixed off-by-one: was size-1, which silently dropped the last option
                for (int i = 0; i < options.size(); i++) {
                    String option = (String) options.get(i);
                    m.addOption(option);
                }
            }`;

    let updated = false;
    if (content.includes(target1)) {
        content = content.replace(target1, replacement1);
        updated = true;
    }
    if (content.includes(target2)) {
        content = content.replace(target2, replacement2);
        updated = true;
    }

    if (updated) {
        fs.writeFileSync(viewPath, content, 'utf8');
        console.log('Successfully patched ReactVlcPlayerView.java');
    } else {
        console.log('ReactVlcPlayerView.java already patched or targets not found');
    }
} else {
    console.log(`ReactVlcPlayerView.java not found at ${viewPath}`);
}
