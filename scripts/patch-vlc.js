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

    let managerUpdated = false;
    if (content.includes(target)) {
        content = content.replace(target, replacement);
        managerUpdated = true;
    }

    const targetPropConst = `    private static final String PROP_VIDEO_ASPECT_RATIO = "videoAspectRatio";`;
    const replacementPropConst = `    private static final String PROP_VIDEO_ASPECT_RATIO = "videoAspectRatio";
    private static final String PROP_RESIZE_MODE = "resizeMode";`;
    if (content.includes(targetPropConst) && !content.includes('PROP_RESIZE_MODE')) {
        content = content.replace(targetPropConst, replacementPropConst);
        managerUpdated = true;
    }

    const targetAspectProp = `    @ReactProp(name = PROP_VIDEO_ASPECT_RATIO)
    public void setVideoAspectRatio(final ReactVlcPlayerView videoView, final String aspectRatio) {
        videoView.setAspectRatio(aspectRatio);
    }`;
    const replacementAspectProp = `    @ReactProp(name = PROP_VIDEO_ASPECT_RATIO)
    public void setVideoAspectRatio(final ReactVlcPlayerView videoView, final String aspectRatio) {
        videoView.setAspectRatio(aspectRatio);
    }

    @ReactProp(name = PROP_RESIZE_MODE)
    public void setResizeMode(final ReactVlcPlayerView videoView, final String resizeMode) {
        videoView.setResizeMode(resizeMode);
    }`;
    if (content.includes(targetAspectProp) && !content.includes('public void setResizeMode')) {
        content = content.replace(targetAspectProp, replacementAspectProp);
        managerUpdated = true;
    }

    const targetTrackProps = `    @ReactProp(name = PROP_AUDIO_TRACK)
    public void setAudioTrack(final ReactVlcPlayerView videoView, final int audioTrack) {
        videoView.setAudioTrack(audioTrack);
    }

    @ReactProp(name = PROP_TEXT_TRACK)
    public void setTextTrack(final ReactVlcPlayerView videoView, final int textTrack) {
        videoView.setTextTrack(textTrack);
    }`;
    const replacementTrackProps = `    @ReactProp(name = PROP_AUDIO_TRACK, defaultInt = -1)
    public void setAudioTrack(final ReactVlcPlayerView videoView, final int audioTrack) {
        videoView.setAudioTrack(audioTrack);
    }

    @ReactProp(name = PROP_TEXT_TRACK, defaultInt = -1)
    public void setTextTrack(final ReactVlcPlayerView videoView, final int textTrack) {
        videoView.setTextTrack(textTrack);
    }`;
    if (content.includes(targetTrackProps) && !content.includes('PROP_AUDIO_TRACK, defaultInt = -1')) {
        content = content.replace(targetTrackProps, replacementTrackProps);
        managerUpdated = true;
    }

    if (managerUpdated) {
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

    const targetHostField = `    private boolean isHostPaused = false;`;
    const replacementHostField = `    private boolean isHostPaused = false;\n    private boolean isJsPaused = false;`;

    const targetHostResume = `    @Override
    public void onHostResume() {
        if (mMediaPlayer != null && isSurfaceViewDestory && isHostPaused) {
            IVLCVout vlcOut = mMediaPlayer.getVLCVout();
            if (!vlcOut.areViewsAttached()) {
                // vlcOut.setVideoSurface(this.getHolder().getSurface(), this.getHolder());
                vlcOut.attachViews(onNewVideoLayoutListener);
                isSurfaceViewDestory = false;
                isPaused = false;
                // this.getHolder().setKeepScreenOn(true);
                mMediaPlayer.play();
            }
        }
    }`;

    const targetHostResumePrevPatched = `    @Override
    public void onHostResume() {
        if (mMediaPlayer != null && isHostPaused) {
            try {
                if (!mMediaPlayer.isReleased()) {
                    IVLCVout vlcOut = mMediaPlayer.getVLCVout();
                    if (!vlcOut.areViewsAttached()) {
                        if (getSurfaceTexture() != null) {
                            vlcOut.setVideoSurface(getSurfaceTexture());
                        }
                        vlcOut.attachViews(onNewVideoLayoutListener);
                    }
                    isHostPaused = false;
                    isSurfaceViewDestory = false;
                    if (!isJsPaused) {
                        isPaused = false;
                        mMediaPlayer.play();
                    }
                }
            } catch (Throwable t) {
                Log.w("ReactVlcPlayerView", "Error in onHostResume", t);
            }
        }
    }`;

    const replacementHostResume = `    @Override
    public void onHostResume() {
        if (mMediaPlayer != null && isHostPaused) {
            try {
                if (!mMediaPlayer.isReleased()) {
                    IVLCVout vlcOut = mMediaPlayer.getVLCVout();
                    if (!vlcOut.areViewsAttached() && getSurfaceTexture() != null) {
                        vlcOut.setVideoSurface(getSurfaceTexture());
                        vlcOut.attachViews(onNewVideoLayoutListener);
                    }
                    isHostPaused = false;
                    isSurfaceViewDestory = false;
                    if (!isJsPaused) {
                        isPaused = false;
                        mMediaPlayer.play();
                    }
                }
            } catch (Throwable t) {
                Log.w("ReactVlcPlayerView", "Error in onHostResume", t);
            }
        }
    }`;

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

    const target5PrevPatched = `        if (mMediaPlayer != null) {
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

    const replacement5 = `        isJsPaused = paused;
        if (mMediaPlayer != null) {
            try {
                if (!mMediaPlayer.isReleased()) {
                    if (paused) {
                        isPaused = true;
                        isHostPaused = false;
                        mMediaPlayer.pause();
                    } else {
                        isPaused = false;
                        isHostPaused = false;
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
                    if (mMediaPlayer.isReleased()) {
                        return;
                    }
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

    const targetFastSeekPatchedPrev = `                    long len = mMediaPlayer.getLength();
                    boolean seekable = mMediaPlayer.isSeekable();`;
    const replacementFastSeekGuard = `                    if (mMediaPlayer.isReleased()) {
                        return;
                    }
                    long len = mMediaPlayer.getLength();
                    boolean seekable = mMediaPlayer.isSeekable();`;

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
                        try {
                            if (!mMediaPlayer.isReleased()) {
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
                        } catch (Throwable ignored) {}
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

    const targetSubPrevPatched = `    public void setSubtitleUri(String subtitleUri) {
        _subtitleUri = subtitleUri;
        if (mMediaPlayer != null && _subtitleUri != null && !_subtitleUri.isEmpty()) {
            mMediaPlayer.addSlave(Media.Slave.Type.Subtitle,  _subtitleUri, true);
        }
    }`;

    const replacementSubNull = `    public void setSubtitleUri(String subtitleUri) {
        _subtitleUri = (subtitleUri != null && !subtitleUri.isEmpty()) ? subtitleUri : null;
        if (mMediaPlayer != null) {
            try {
                if (!mMediaPlayer.isReleased()) {
                    if (_subtitleUri != null) {
                        mMediaPlayer.addSlave(Media.Slave.Type.Subtitle, _subtitleUri, true);
                    } else if (mTextTrack == -1) {
                        mMediaPlayer.setSpuTrack(-1);
                    }
                }
            } catch (Throwable t) {
                Log.w("ReactVlcPlayerView", "Error updating subtitleUri", t);
            }
        }
    }`;

    const targetSrcField = `    private ReadableMap srcMap;`;
    const replacementSrcField = `    private ReadableMap srcMap;
    private String mActiveSourceKey = null;
    private String mResizeMode = "contain";
    private int mViewWidth = 0;
    private int mViewHeight = 0;
    private int mTextTrack = -1;
    private int mAudioTrack = -1;
    private boolean mInitialSpuSynced = false;`;

    const targetSrcFieldPrevPatched = `    private ReadableMap srcMap;
    private String mActiveSourceKey = null;`;
    const replacementSrcFieldAddResize = `    private ReadableMap srcMap;
    private String mActiveSourceKey = null;
    private String mResizeMode = "contain";
    private int mViewWidth = 0;
    private int mViewHeight = 0;
    private int mTextTrack = -1;
    private int mAudioTrack = -1;
    private boolean mInitialSpuSynced = false;`;

    const targetSrcFieldAddTracks = `    private String mResizeMode = "contain";
    private int mViewWidth = 0;
    private int mViewHeight = 0;`;
    const replacementSrcFieldAddTracks = `    private String mResizeMode = "contain";
    private int mViewWidth = 0;
    private int mViewHeight = 0;
    private int mTextTrack = -1;
    private int mAudioTrack = -1;
    private boolean mInitialSpuSynced = false;`;

    const targetSetSrcMap = `    public void setSrc(ReadableMap src) {
        this.srcMap = src;
        createPlayer(true, false);
    }`;

    const targetSetSrcMapPrevPatched = `    private String buildSourceKey(ReadableMap map) {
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
        try {
            if (nextKey.equals(mActiveSourceKey) && libvlc != null && mMediaPlayer != null && !mMediaPlayer.isReleased()) {
                return;
            }
        } catch (Throwable ignored) {}
        this.srcMap = src;
        createPlayer(true, false);
        if (libvlc != null && mMediaPlayer != null) {
            mActiveSourceKey = nextKey;
        }
    }`;

    const targetCreatePlayerScale = `            mMediaPlayer.setScale(0);`;
    const replacementCreatePlayerScale = `            mMediaPlayer.setScale(0);
            mInitialSpuSynced = false;
            mActiveSourceKey = buildSourceKey(srcMap);
            applyResizeMode();
            if (mAudioTrack >= 0) {
                mMediaPlayer.setAudioTrack(mAudioTrack);
            }
            if ((_subtitleUri == null || _subtitleUri.isEmpty()) && mTextTrack == -1) {
                mMediaPlayer.setSpuTrack(-1);
            }`;

    const targetCreatePlayerTracksPrev = `            mMediaPlayer.setScale(0);
            mActiveSourceKey = buildSourceKey(srcMap);
            applyResizeMode();`;
    const replacementCreatePlayerTracksPrev = `            mMediaPlayer.setScale(0);
            mInitialSpuSynced = false;
            mActiveSourceKey = buildSourceKey(srcMap);
            applyResizeMode();
            if (mAudioTrack >= 0) {
                mMediaPlayer.setAudioTrack(mAudioTrack);
            }
            if ((_subtitleUri == null || _subtitleUri.isEmpty()) && mTextTrack == -1) {
                mMediaPlayer.setSpuTrack(-1);
            }`;

    const targetTrackSetters = `    public void setAudioTrack(int track) {
        if (mMediaPlayer != null) {
            mMediaPlayer.setAudioTrack(track);
        }
    }

    public void setTextTrack(int track) {
        if (mMediaPlayer != null) {
            mMediaPlayer.setSpuTrack(track);
        }
    }`;
    const replacementTrackSetters = `    public void setAudioTrack(int track) {
        mAudioTrack = track;
        if (mMediaPlayer != null) {
            try {
                if (!mMediaPlayer.isReleased() && track >= 0) {
                    mMediaPlayer.setAudioTrack(track);
                }
            } catch (Throwable ignored) {}
        }
    }

    public void setTextTrack(int track) {
        mTextTrack = track;
        if (mMediaPlayer != null) {
            try {
                if (!mMediaPlayer.isReleased()) {
                    mMediaPlayer.setSpuTrack(track);
                }
            } catch (Throwable ignored) {}
        }
    }`;

    const targetSpuSync = `        if(mMediaPlayer.getSpuTracksCount() > 0) {
            MediaPlayer.TrackDescription[] spuTracks = mMediaPlayer.getSpuTracks();`;
    const replacementSpuSync = `        if(mMediaPlayer.getSpuTracksCount() > 0) {
            if (!mInitialSpuSynced) {
                mInitialSpuSynced = true;
                if (mTextTrack == -1 && (_subtitleUri == null || _subtitleUri.isEmpty())) {
                    try { mMediaPlayer.setSpuTrack(-1); } catch (Throwable ignored) {}
                } else if (mTextTrack >= 0) {
                    try { mMediaPlayer.setSpuTrack(mTextTrack); } catch (Throwable ignored) {}
                }
            }
            MediaPlayer.TrackDescription[] spuTracks = mMediaPlayer.getSpuTracks();`;

    const targetLayoutChange = `        @Override
        public void onLayoutChange(View view, int i, int i1, int i2, int i3, int i4, int i5, int i6, int i7) {
            if (view.getWidth() > 0 && view.getHeight() > 0) {
                mVideoWidth = view.getWidth(); // 获取宽度
                mVideoHeight = view.getHeight(); // 获取高度
                if (mMediaPlayer != null) {
                    IVLCVout vlcOut = mMediaPlayer.getVLCVout();
                    vlcOut.setWindowSize(mVideoWidth, mVideoHeight);
                    if (autoAspectRatio) {
                        mMediaPlayer.setAspectRatio(mVideoWidth + ":" + mVideoHeight);
                    }
                }
            }
        }`;
    const replacementLayoutChange = `        @Override
        public void onLayoutChange(View view, int i, int i1, int i2, int i3, int i4, int i5, int i6, int i7) {
            if (view.getWidth() > 0 && view.getHeight() > 0) {
                mViewWidth = view.getWidth();
                mViewHeight = view.getHeight();
                if (mVideoWidth <= 0) mVideoWidth = mViewWidth;
                if (mVideoHeight <= 0) mVideoHeight = mViewHeight;
                if (mMediaPlayer != null) {
                    IVLCVout vlcOut = mMediaPlayer.getVLCVout();
                    vlcOut.setWindowSize(mViewWidth, mViewHeight);
                    if (autoAspectRatio) {
                        mMediaPlayer.setAspectRatio(mViewWidth + ":" + mViewHeight);
                    } else {
                        applyResizeMode();
                    }
                }
            }
        }`;

    const targetNewVideoLayout = `            WritableMap map = Arguments.createMap();
            map.putInt("mVideoWidth", mVideoWidth);`;
    const replacementNewVideoLayout = `            post(new Runnable() {
                @Override
                public void run() {
                    applyResizeMode();
                }
            });
            WritableMap map = Arguments.createMap();
            map.putInt("mVideoWidth", mVideoWidth);`;

    const targetAspectMethod = `    public void setAutoAspectRatio(boolean auto) {
        autoAspectRatio = auto;
    }`;
    const replacementAspectMethod = `    public void setAutoAspectRatio(boolean auto) {
        autoAspectRatio = auto;
    }

    public void setResizeMode(String resizeMode) {
        String next = (resizeMode != null && !resizeMode.isEmpty()) ? resizeMode : "contain";
        if (next.equals(this.mResizeMode)) {
            return;
        }
        this.mResizeMode = next;
        applyResizeMode();
    }

    private void applyResizeMode() {
        if (mMediaPlayer == null) return;
        try {
            if (mMediaPlayer.isReleased()) return;
            int viewW = mViewWidth > 0 ? mViewWidth : getWidth();
            int viewH = mViewHeight > 0 ? mViewHeight : getHeight();
            if ("fill".equals(mResizeMode)) {
                setTransform(new android.graphics.Matrix());
                mMediaPlayer.setScale(0);
                if (viewW > 0 && viewH > 0) {
                    mMediaPlayer.setAspectRatio(viewW + ":" + viewH);
                }
            } else if ("cover".equals(mResizeMode)) {
                mMediaPlayer.setAspectRatio(null);
                mMediaPlayer.setScale(0);
                android.graphics.Matrix matrix = new android.graphics.Matrix();
                if (viewW > 0 && viewH > 0 && mVideoWidth > 0 && mVideoHeight > 0) {
                    float effW = (mVideoVisibleWidth > 0) ? mVideoVisibleWidth : mVideoWidth;
                    float effH = (mVideoVisibleHeight > 0) ? mVideoVisibleHeight : mVideoHeight;
                    if (mSarNum > 0 && mSarDen > 0 && mSarNum != mSarDen) {
                        effW = effW * ((float) mSarNum / (float) mSarDen);
                    }
                    float videoRatio = effW / Math.max(1f, effH);
                    float viewRatio = (float) viewW / Math.max(1f, (float) viewH);
                    if (videoRatio > 0f && viewRatio > 0f) {
                        float scale = Math.max(viewRatio / videoRatio, videoRatio / viewRatio);
                        if (scale > 1.005f) {
                            matrix.setScale(scale, scale, viewW / 2f, viewH / 2f);
                        }
                    }
                }
                setTransform(matrix);
            } else {
                setTransform(new android.graphics.Matrix());
                mMediaPlayer.setScale(0);
                if (!autoAspectRatio) {
                    mMediaPlayer.setAspectRatio(null);
                }
            }
            invalidate();
        } catch (Throwable t) {
            Log.w("ReactVlcPlayerView", "Error applying resizeMode", t);
        }
    }`;

    const targetSurfaceCallbacks = `    @Override
    public void onSurfaceTextureAvailable(SurfaceTexture surface, int width, int height) {
        mVideoWidth = width;
        mVideoHeight = height;
        surfaceVideo = new Surface(surface);
        createPlayer(true, false);
    }

    @Override
    public void onSurfaceTextureSizeChanged(SurfaceTexture surface, int width, int height) {

    }

    @Override
    public boolean onSurfaceTextureDestroyed(SurfaceTexture surface) {
        return true;
    }`;
    const replacementSurfaceCallbacks = `    @Override
    public void onSurfaceTextureAvailable(SurfaceTexture surface, int width, int height) {
        mViewWidth = width;
        mViewHeight = height;
        if (mVideoWidth <= 0) mVideoWidth = width;
        if (mVideoHeight <= 0) mVideoHeight = height;
        surfaceVideo = new Surface(surface);
        if (mMediaPlayer != null && libvlc != null) {
            try {
                if (!mMediaPlayer.isReleased()) {
                    IVLCVout vlcOut = mMediaPlayer.getVLCVout();
                    if (!vlcOut.areViewsAttached()) {
                        vlcOut.addCallback(callback);
                        vlcOut.setVideoSurface(surface);
                        vlcOut.attachViews(onNewVideoLayoutListener);
                    }
                    vlcOut.setWindowSize(width, height);
                    isSurfaceViewDestory = false;
                    applyResizeMode();
                    if (!isPaused) {
                        mMediaPlayer.play();
                    }
                    return;
                }
            } catch (Throwable t) {
                Log.w("ReactVlcPlayerView", "Error reattaching surface to existing player", t);
            }
        }
        createPlayer(true, false);
    }

    @Override
    public void onSurfaceTextureSizeChanged(SurfaceTexture surface, int width, int height) {
        mViewWidth = width;
        mViewHeight = height;
        if (mMediaPlayer != null) {
            try {
                if (!mMediaPlayer.isReleased()) {
                    mMediaPlayer.getVLCVout().setWindowSize(width, height);
                    applyResizeMode();
                }
            } catch (Throwable ignored) {}
        }
    }

    @Override
    public boolean onSurfaceTextureDestroyed(SurfaceTexture surface) {
        if (mMediaPlayer != null) {
            try {
                if (!mMediaPlayer.isReleased()) {
                    IVLCVout vlcOut = mMediaPlayer.getVLCVout();
                    if (vlcOut.areViewsAttached()) {
                        vlcOut.detachViews();
                    }
                    vlcOut.removeCallback(callback);
                }
            } catch (Throwable ignored) {}
        }
        isSurfaceViewDestory = true;
        return true;
    }`;

    if (content.includes(targetRelease) && !content.includes('mCurrentPfd.close()')) {
        content = content.replace(targetRelease, replacementRelease);
        updated = true;
    }
    if (content.includes(targetHostField) && !content.includes('isJsPaused')) {
        content = content.replace(targetHostField, replacementHostField);
        updated = true;
    }
    if (content.includes(targetHostResume)) {
        content = content.replace(targetHostResume, replacementHostResume);
        updated = true;
    } else if (content.includes(targetHostResumePrevPatched)) {
        content = content.replace(targetHostResumePrevPatched, replacementHostResume);
        updated = true;
    }
    if (content.includes(target4)) {
        content = content.replace(target4, replacement4);
        updated = true;
    }
    if (content.includes(target5)) {
        content = content.replace(target5, replacement5);
        updated = true;
    } else if (content.includes(target5PrevPatched) && !content.includes('isJsPaused = paused;')) {
        content = content.replace(target5PrevPatched, replacement5);
        updated = true;
    }
    if (content.includes(targetFastSeek)) {
        content = content.replace(targetFastSeek, replacementFastSeek);
        updated = true;
    } else if (content.includes(targetFastSeekPrev)) {
        content = content.replace(targetFastSeekPrev, replacementFastSeek);
        updated = true;
    } else if (content.includes(targetFastSeekPatchedPrev) && !content.includes('if (mMediaPlayer.isReleased()) {\n                        return;\n                    }\n                    long len = mMediaPlayer.getLength();')) {
        content = content.replace(targetFastSeekPatchedPrev, replacementFastSeekGuard);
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
    } else if (content.includes('boolean isPlaying = mMediaPlayer.isPlaying();\n                        long currentTime = mMediaPlayer.getTime();')) {
        const prevRunIdx = content.indexOf('    private void setProgressUpdateRunnable() {');
        const prevRunEnd = content.indexOf('    /*************\n     * Events  Listener', prevRunIdx);
        if (prevRunIdx !== -1 && prevRunEnd !== -1) {
            content = content.slice(0, prevRunIdx) + replacementProgressRunnable + '\n\n\n' + content.slice(prevRunEnd);
            updated = true;
        }
    }
    if (content.includes(targetSubNull)) {
        content = content.replace(targetSubNull, replacementSubNull);
        updated = true;
    } else if (content.includes(targetSubPrevPatched)) {
        content = content.replace(targetSubPrevPatched, replacementSubNull);
        updated = true;
    }
    if (content.includes(targetSrcFieldAddTracks) && !content.includes('mInitialSpuSynced')) {
        content = content.replace(targetSrcFieldAddTracks, replacementSrcFieldAddTracks);
        updated = true;
    } else if (content.includes(targetSrcFieldPrevPatched) && !content.includes('mResizeMode')) {
        content = content.replace(targetSrcFieldPrevPatched, replacementSrcFieldAddResize);
        updated = true;
    } else if (content.includes(targetSrcField) && !content.includes('mActiveSourceKey')) {
        content = content.replace(targetSrcField, replacementSrcField);
        updated = true;
    }
    if (content.includes(targetSetSrcMap)) {
        content = content.replace(targetSetSrcMap, replacementSetSrcMap);
        updated = true;
    } else if (content.includes(targetSetSrcMapPrevPatched)) {
        content = content.replace(targetSetSrcMapPrevPatched, replacementSetSrcMap);
        updated = true;
    }
    if (content.includes(targetCreatePlayerTracksPrev) && !content.includes('mInitialSpuSynced = false;')) {
        content = content.replace(targetCreatePlayerTracksPrev, replacementCreatePlayerTracksPrev);
        updated = true;
    } else if (content.includes(targetCreatePlayerScale) && !content.includes('mActiveSourceKey = buildSourceKey(srcMap);')) {
        content = content.replace(targetCreatePlayerScale, replacementCreatePlayerScale);
        updated = true;
    }
    if (content.includes(targetTrackSetters)) {
        content = content.replace(targetTrackSetters, replacementTrackSetters);
        updated = true;
    }
    if (content.includes(targetSpuSync) && !content.includes('mInitialSpuSynced = true;')) {
        content = content.replace(targetSpuSync, replacementSpuSync);
        updated = true;
    }
    if (content.includes(targetLayoutChange)) {
        content = content.replace(targetLayoutChange, replacementLayoutChange);
        updated = true;
    }
    if (content.includes(targetNewVideoLayout) && !content.includes('applyResizeMode();')) {
        content = content.replace(targetNewVideoLayout, replacementNewVideoLayout);
        updated = true;
    }
    if (content.includes(targetAspectMethod) && !content.includes('public void setResizeMode')) {
        content = content.replace(targetAspectMethod, replacementAspectMethod);
        updated = true;
    }
    if (content.includes(targetSurfaceCallbacks)) {
        content = content.replace(targetSurfaceCallbacks, replacementSurfaceCallbacks);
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
