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

    const targetField = `    private MediaPlayer mMediaPlayer = null;`;
    const replacementField = `    private MediaPlayer mMediaPlayer = null;\n    private android.os.ParcelFileDescriptor mCurrentPfd = null;`;

    const target3 = `            Media m = null;
            if (isNetwork) {
                Uri uri = Uri.parse(uriString);
                m = new Media(libvlc, uri);
            } else {
                m = new Media(libvlc, uriString);
            }`;

    const target3_prev = `            Media m = null;
            if (isNetwork || (uriString != null && (uriString.startsWith("content://") || uriString.startsWith("file://") || uriString.startsWith("http://") || uriString.startsWith("https://")))) {
                Uri uri = Uri.parse(uriString);
                m = new Media(libvlc, uri);
            } else {
                m = new Media(libvlc, uriString);
            }`;

    const replacement3 = `            if (mCurrentPfd != null) {
                try { mCurrentPfd.close(); } catch (Throwable ignored) {}
                mCurrentPfd = null;
            }
            Media m = null;
            if (uriString != null && uriString.startsWith("content://")) {
                try {
                    Uri contentUri = Uri.parse(uriString);
                    mCurrentPfd = getContext().getContentResolver().openFileDescriptor(contentUri, "r");
                    if (mCurrentPfd != null) {
                        m = new Media(libvlc, mCurrentPfd.getFileDescriptor());
                    } else {
                        m = new Media(libvlc, contentUri);
                    }
                } catch (Throwable t) {
                    Log.e("ReactVlcPlayerView", "Error opening content URI fd: " + uriString, t);
                    m = new Media(libvlc, Uri.parse(uriString));
                }
            } else if (uriString != null && (uriString.startsWith("file://") || uriString.startsWith("/"))) {
                String cleanPath = uriString.startsWith("file://") ? Uri.parse(uriString).getPath() : uriString;
                m = new Media(libvlc, cleanPath);
            } else if (isNetwork || (uriString != null && (uriString.startsWith("http://") || uriString.startsWith("https://")))) {
                Uri uri = Uri.parse(uriString);
                m = new Media(libvlc, uri);
            } else {
                m = new Media(libvlc, uriString);
            }`;

    const targetRelease = `        mMediaPlayer.release();
        libvlc.release();
        libvlc = null;`;

    const replacementRelease = `        if (mCurrentPfd != null) {
            try { mCurrentPfd.close(); } catch (Throwable ignored) {}
            mCurrentPfd = null;
        }
        mMediaPlayer.release();
        libvlc.release();
        libvlc = null;`;

    const target4 = `    @Override
    public void onHostPause() {
        if (!isPaused && mMediaPlayer != null) {
            isPaused = true;
            isHostPaused = true;
            mMediaPlayer.pause();
            // this.getHolder().setKeepScreenOn(false);
            WritableMap map = Arguments.createMap();
            map.putString("type", "Paused");
            eventEmitter.onVideoStateChange(map);
        }
        Log.i("onHostPause", "---------onHostPause------------>");
    }`;

    const replacement4 = `    @Override
    public void onHostPause() {
        if (!isPaused && mMediaPlayer != null) {
            isPaused = true;
            isHostPaused = true;
            try {
                if (!mMediaPlayer.isReleased()) {
                    mMediaPlayer.pause();
                }
            } catch (Throwable t) {
                Log.w("ReactVlcPlayerView", "Error in onHostPause pause", t);
            }
            // this.getHolder().setKeepScreenOn(false);
            WritableMap map = Arguments.createMap();
            map.putString("type", "Paused");
            eventEmitter.onVideoStateChange(map);
        }
        Log.i("onHostPause", "---------onHostPause------------>");
    }`;

    const target5 = `        if (mMediaPlayer != null) {
            if (paused) {
                isPaused = true;
                mMediaPlayer.pause();
            } else {
                isPaused = false;
                mMediaPlayer.play();
                Log.i("do play:", true + "");
            }
        }`;

    const replacement5 = `        if (mMediaPlayer != null) {
            try {
                if (!mMediaPlayer.isReleased()) {
                    if (paused) {
                        isPaused = true;
                        mMediaPlayer.pause();
                    } else {
                        isPaused = false;
                        mMediaPlayer.play();
                        Log.i("do play:", true + "");
                    }
                }
            } catch (Throwable t) {
                Log.w("ReactVlcPlayerView", "Error in setPausedModifier", t);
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
    if (content.includes(targetField) && !content.includes('mCurrentPfd')) {
        content = content.replace(targetField, replacementField);
        updated = true;
    }
    if (content.includes(target3)) {
        content = content.replace(target3, replacement3);
        updated = true;
    } else if (content.includes(target3_prev)) {
        content = content.replace(target3_prev, replacement3);
        updated = true;
    }
    const targetFastSeek = `    public void setPosition(float position) {
        if (mMediaPlayer != null) {
            if (position >= 0 && position <= 1) {
                mMediaPlayer.setPosition(position);
            }
        }
    }`;

    const targetFastSeekPrev = `    public void setPosition(float position) {
        if (mMediaPlayer != null) {
            if (position >= 0 && position <= 1) {
                // Use fast keyframe seeking (fast=true) to avoid multi-second GOP decode stalls on 10s seeks
                mMediaPlayer.setPosition(position, true);
            }
        }
    }`;

    const replacementFastSeek = `    public void setPosition(float position) {
        if (mMediaPlayer != null) {
            if (position >= 0 && position <= 1) {
                try {
                    long len = mMediaPlayer.getLength();
                    boolean seekable = mMediaPlayer.isSeekable();
                    if (len <= 0 || !seekable) {
                        Log.w("ReactVlcPlayerView", "Ignoring seek on unseekable/lengthless media: len=" + len + " seekable=" + seekable);
                        return;
                    }
                    if (position > 1e-5f) {
                        long targetTimeMs = Math.min(Math.max(0L, len - 250L), (long) (position * (double) len));
                        if (mMediaPlayer.setTime(targetTimeMs, true) < 0) {
                            mMediaPlayer.setPosition(position, true);
                        }
                    } else {
                        // Use fast keyframe seeking (fast=true) to avoid multi-second GOP decode stalls on 10s seeks
                        mMediaPlayer.setPosition(position, true);
                    }
                } catch (Throwable t) {
                    Log.w("ReactVlcPlayerView", "Error seeking media player", t);
                }
            }
        }
    }`;

    const targetProgressInterval = `    public void setmProgressUpdateInterval(float interval) {
        mProgressUpdateInterval = interval;
        createPlayer(true, false);
    }`;

    const replacementProgressInterval = `    public void setmProgressUpdateInterval(float interval) {
        mProgressUpdateInterval = interval;
        if (mMediaPlayer != null && libvlc != null) {
            setProgressUpdateRunnable();
        }
    }`;

    const targetProgressRunnable = `    private void setProgressUpdateRunnable() {
        if (mMediaPlayer != null && mProgressUpdateInterval > 0){
            new Thread() {
                @Override
                public void run() {
                    super.run();

                    mProgressUpdateRunnable = new Runnable() {
                        @Override
                        public void run() {
                            if (mMediaPlayer != null && !isPaused) {
                                long currentTime = 0;
                                long totalLength = 0;
                                WritableMap event = Arguments.createMap();
                                boolean isPlaying = mMediaPlayer.isPlaying();
                                currentTime = mMediaPlayer.getTime();
                                float position = mMediaPlayer.getPosition();
                                totalLength = mMediaPlayer.getLength();
                                WritableMap map = Arguments.createMap();
                                map.putBoolean("isPlaying", isPlaying);
                                map.putDouble("position", position);
                                map.putDouble("currentTime", currentTime);
                                map.putDouble("duration", totalLength);
                                updateVideoInfo();
                                eventEmitter.sendEvent(map, VideoEventEmitter.EVENT_PROGRESS);
                            }

                            mProgressUpdateHandler.postDelayed(mProgressUpdateRunnable, Math.round(mProgressUpdateInterval));
                        }
                    };

                    mProgressUpdateHandler.postDelayed(mProgressUpdateRunnable, 0);
                }
            }.start();
        }
    }`;

    const replacementProgressRunnable = `    private void setProgressUpdateRunnable() {
        if (mProgressUpdateRunnable != null) {
            mProgressUpdateHandler.removeCallbacks(mProgressUpdateRunnable);
            mProgressUpdateRunnable = null;
        }
        if (mMediaPlayer != null && mProgressUpdateInterval > 0) {
            mProgressUpdateRunnable = new Runnable() {
                @Override
                public void run() {
                    if (mMediaPlayer != null && !isPaused) {
                        boolean isPlaying = mMediaPlayer.isPlaying();
                        long currentTime = mMediaPlayer.getTime();
                        float position = mMediaPlayer.getPosition();
                        long totalLength = mMediaPlayer.getLength();
                        boolean seekable = true;
                        try {
                            seekable = mMediaPlayer.isSeekable();
                        } catch (Throwable ignored) {}
                        WritableMap map = Arguments.createMap();
                        map.putBoolean("isPlaying", isPlaying);
                        map.putBoolean("isSeekable", seekable);
                        map.putDouble("position", position);
                        map.putDouble("currentTime", currentTime);
                        map.putDouble("duration", totalLength);
                        updateVideoInfo();
                        eventEmitter.sendEvent(map, VideoEventEmitter.EVENT_PROGRESS);
                    }
                    if (mProgressUpdateRunnable == this) {
                        mProgressUpdateHandler.postDelayed(this, Math.round(mProgressUpdateInterval));
                    }
                }
            };
            mProgressUpdateHandler.postDelayed(mProgressUpdateRunnable, 0);
        }
    }`;

    const targetVideoInfo = `    private void updateVideoInfo() {
        // Create a hash of the video info to compare for changes
        StringBuilder infoHash = new StringBuilder();
        
        infoHash.append("duration:").append(mMediaPlayer.getLength()).append(";");`;

    const replacementVideoInfo = `    private void updateVideoInfo() {
        // Create a hash of the video info to compare for changes
        StringBuilder infoHash = new StringBuilder();
        boolean seekable = true;
        try {
            seekable = mMediaPlayer.isSeekable();
        } catch (Throwable ignored) {}

        infoHash.append("duration:").append(mMediaPlayer.getLength()).append(";seekable:").append(seekable).append(";");`;

    const targetVideoInfoMap = `            WritableMap info = Arguments.createMap();

            info.putDouble("duration", mMediaPlayer.getLength());`;

    const replacementVideoInfoMap = `            WritableMap info = Arguments.createMap();

            info.putDouble("duration", mMediaPlayer.getLength());
            info.putBoolean("isSeekable", seekable);`;

    const targetSubNull = `    public void setSubtitleUri(String subtitleUri) {
        _subtitleUri = subtitleUri;
        if (mMediaPlayer != null) {
            mMediaPlayer.addSlave(Media.Slave.Type.Subtitle,  _subtitleUri, true);
        }
    }`;

    const replacementSubNull = `    public void setSubtitleUri(String subtitleUri) {
        _subtitleUri = subtitleUri;
        if (mMediaPlayer != null && _subtitleUri != null && !_subtitleUri.isEmpty()) {
            mMediaPlayer.addSlave(Media.Slave.Type.Subtitle,  _subtitleUri, true);
        }
    }`;

    const targetSrcField = `    private ReadableMap srcMap;`;
    const replacementSrcField = `    private ReadableMap srcMap;
    private String mActiveSourceKey = null;`;

    const targetSetSrcMap = `    public void setSrc(ReadableMap src) {
        this.srcMap = src;
        createPlayer(true, false);
    }`;

    const replacementSetSrcMap = `    private String buildSourceKey(ReadableMap map) {
        if (map == null) return "";
        String uri = map.hasKey("uri") ? map.getString("uri") : "";
        boolean isNet = map.hasKey("isNetwork") && map.getBoolean("isNetwork");
        boolean autoplay = !map.hasKey("autoplay") || map.getBoolean("autoplay");
        int initType = map.hasKey("initType") ? map.getInt("initType") : 1;
        ReadableArray initOpts = map.hasKey("initOptions") ? map.getArray("initOptions") : null;
        return (uri != null ? uri : "") + "|" + isNet + "|" + autoplay + "|" + initType + "|" + (initOpts != null ? initOpts.toString() : "");
    }

    public void setSrc(ReadableMap src) {
        String nextKey = buildSourceKey(src);
        if (nextKey.equals(mActiveSourceKey) && libvlc != null && mMediaPlayer != null) {
            return;
        }
        this.srcMap = src;
        createPlayer(true, false);
        if (libvlc != null && mMediaPlayer != null) {
            mActiveSourceKey = nextKey;
        }
    }`;

    if (content.includes(targetRelease) && !content.includes('mCurrentPfd.close()')) {
        content = content.replace(targetRelease, replacementRelease);
        updated = true;
    }
    if (content.includes(target4)) {
        content = content.replace(target4, replacement4);
        updated = true;
    }
    if (content.includes(target5)) {
        content = content.replace(target5, replacement5);
        updated = true;
    }
    if (content.includes(targetFastSeek)) {
        content = content.replace(targetFastSeek, replacementFastSeek);
        updated = true;
    } else if (content.includes(targetFastSeekPrev)) {
        content = content.replace(targetFastSeekPrev, replacementFastSeek);
        updated = true;
    }
    if (content.includes(targetVideoInfo) && !content.includes(';seekable:')) {
        content = content.replace(targetVideoInfo, replacementVideoInfo);
        updated = true;
    }
    if (content.includes(targetVideoInfoMap) && !content.includes('info.putBoolean("isSeekable"')) {
        content = content.replace(targetVideoInfoMap, replacementVideoInfoMap);
        updated = true;
    }
    if (content.includes(targetProgressInterval)) {
        content = content.replace(targetProgressInterval, replacementProgressInterval);
        updated = true;
    }
    if (content.includes(targetProgressRunnable)) {
        content = content.replace(targetProgressRunnable, replacementProgressRunnable);
        updated = true;
    }
    if (content.includes(targetSubNull)) {
        content = content.replace(targetSubNull, replacementSubNull);
        updated = true;
    }
    if (content.includes(targetSrcField) && !content.includes('mActiveSourceKey')) {
        content = content.replace(targetSrcField, replacementSrcField);
        updated = true;
    }
    if (content.includes(targetSetSrcMap) && !content.includes('buildSourceKey')) {
        content = content.replace(targetSetSrcMap, replacementSetSrcMap);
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

// 3. Patch VLCPlayer.js to memoize source/src identity across unrelated re-renders
const vlcJsPath = path.resolve(__dirname, '../node_modules/react-native-vlc-media-player/VLCPlayer.js');
if (fs.existsSync(vlcJsPath)) {
    let vlcJs = normalizeLF(fs.readFileSync(vlcJsPath, 'utf8'));
    const targetRender = `    const source = resolveAssetSource(this.props.source) || {};

    let uri = source.uri || "";
    if (uri && uri.match(/^\\//)) {
      uri = \`file://\${uri}\`;
    }

    let isNetwork = !!(uri && uri.match(/^https?:/));
    const isAsset = !!(
      uri && uri.match(/^(assets-library|file|content|ms-appx|ms-appdata):/)
    );
    if (!isAsset) {
      isNetwork = true;
    }
    if (uri && uri.match(/^\\//)) {
      isNetwork = false;
    }
    source.isNetwork = isNetwork;
    source.autoplay = this.props.autoplay;
    source.initOptions = source.initOptions || [];

    if (this.props.repeat) { 
      const existingRepeat = source.initOptions.find(item => item.startsWith('--repeat') || item.startsWith('--input-repeat'));
      if (!existingRepeat) {
        source.initOptions.push("--repeat");
      }
    }

    const nativeProps = Object.assign({}, this.props);
    Object.assign(nativeProps, {
      style: [styles.base, nativeProps.style],
      source: source,
      src: {
        uri,
        isNetwork,
        isAsset,
        type: source.type || "",
        mainVer: source.mainVer || 0,
        patchVer: source.patchVer || 0,
      },`;
    const replacementRender = `    const resolvedSource = resolveAssetSource(this.props.source) || {};

    let uri = resolvedSource.uri || "";
    if (uri && uri.match(/^\\//)) {
      uri = \`file://\${uri}\`;
    }

    let isNetwork = !!(uri && uri.match(/^https?:/));
    const isAsset = !!(
      uri && uri.match(/^(assets-library|file|content|ms-appx|ms-appdata):/)
    );
    if (!isAsset) {
      isNetwork = true;
    }
    if (uri && uri.match(/^\\//)) {
      isNetwork = false;
    }

    const baseInitOptions = Array.isArray(resolvedSource.initOptions)
      ? resolvedSource.initOptions
      : [];
    const initOptions = this.props.repeat && !baseInitOptions.find(item => item.startsWith('--repeat') || item.startsWith('--input-repeat'))
      ? [...baseInitOptions, "--repeat"]
      : baseInitOptions;

    const initType = resolvedSource.initType;
    const type = resolvedSource.type || "";
    const mainVer = resolvedSource.mainVer || 0;
    const patchVer = resolvedSource.patchVer || 0;
    const autoplay = this.props.autoplay;
    const memoKey = \`\${uri}|\${isNetwork ? 1 : 0}|\${isAsset ? 1 : 0}|\${autoplay ? 1 : 0}|\${initType ?? ''}|\${type}|\${mainVer}|\${patchVer}|\${initOptions.join('\\u0001')}\`;

    if (!this._memoizedSrcPair || this._memoizedSrcPair.key !== memoKey) {
      this._memoizedSrcPair = {
        key: memoKey,
        source: {
          ...resolvedSource,
          uri,
          isNetwork,
          autoplay,
          initOptions,
        },
        src: {
          uri,
          isNetwork,
          isAsset,
          type,
          mainVer,
          patchVer,
        },
      };
    }

    const nativeProps = Object.assign({}, this.props, {
      style: [styles.base, this.props.style],
      source: this._memoizedSrcPair.source,
      src: this._memoizedSrcPair.src,`;
    if (vlcJs.includes(targetRender) && !vlcJs.includes('_memoizedSrcPair')) {
        vlcJs = vlcJs.replace(targetRender, replacementRender);
        fs.writeFileSync(vlcJsPath, vlcJs, 'utf8');
        console.log('Successfully patched VLCPlayer.js');
    } else {
        console.log('VLCPlayer.js already patched or target not found');
    }
}
