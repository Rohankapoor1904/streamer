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

    const replacementFastSeek = `    public void setPosition(float position) {
        if (mMediaPlayer != null) {
            if (position >= 0 && position <= 1) {
                // Use fast keyframe seeking (fast=true) to avoid multi-second GOP decode stalls on 10s seeks
                mMediaPlayer.setPosition(position, true);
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
                        WritableMap map = Arguments.createMap();
                        map.putBoolean("isPlaying", isPlaying);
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
    }
    if (content.includes(targetProgressInterval)) {
        content = content.replace(targetProgressInterval, replacementProgressInterval);
        updated = true;
    }
    if (content.includes(targetProgressRunnable)) {
        content = content.replace(targetProgressRunnable, replacementProgressRunnable);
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
