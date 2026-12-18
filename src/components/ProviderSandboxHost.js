import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { WebView } from 'react-native-webview';
import { SANDBOX_RUNTIME } from '../lib/sandbox/generated/sandboxRuntime.generated';
import { sandboxBridge } from '../lib/sandbox/sandboxBridge';

const CSP = [
  "default-src 'none'",
  "script-src 'unsafe-inline' 'unsafe-eval' blob: data:",
  'worker-src blob: data: self *',
  'child-src blob: data: self *',
  "connect-src 'none'",
  "img-src 'none'",
  "style-src 'none'",
  "frame-src 'none'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

const SANDBOX_ORIGIN = 'https://provider-sandbox.invalid/';

const escapeInlineScript = (runtime) =>
  runtime
    .replace(/<\/script/gi, '<\\/script')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');

const buildHtml = (runtime) => `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${CSP}">
</head>
<body>
<script>${escapeInlineScript(runtime)}</script>
</body>
</html>`;

const SANDBOX_SOURCE = {
  html: buildHtml(SANDBOX_RUNTIME),
  baseUrl: SANDBOX_ORIGIN,
};

const ProviderSandboxHost = () => {
  const webViewRef = useRef(null);
  const reloadingRef = useRef(false);
  const [reloadKey, setReloadKey] = useState(0);

  const inject = useCallback((script) => {
    webViewRef.current?.injectJavaScript(script);
  }, []);

  // Remount via reloadKey instead of calling webViewRef.current.reload():
  // .reload() attempts a network load of the synthetic SANDBOX_ORIGIN
  // (.invalid) without the inline HTML runtime, permanently breaking ready.
  const requestReload = useCallback(() => {
    reloadingRef.current = true;
    sandboxBridge.handleReload();
    setReloadKey((k) => k + 1);
  }, []);

  const handleRendererGone = useCallback(() => {
    reloadingRef.current = true;
    sandboxBridge.handleReload();
    setReloadKey((k) => k + 1);
  }, []);

  useEffect(() => {
    reloadingRef.current = false;
    sandboxBridge.register(inject, requestReload);
    return () => {
      if (reloadingRef.current) {
        // Keep queued invokes triggered during remount until the fresh WebView registers.
        sandboxBridge.detachForReload();
      } else {
        sandboxBridge.unregister();
      }
    };
  }, [inject, requestReload, reloadKey]);

  const onMessage = useCallback((event) => {
    sandboxBridge.handleSandboxMessage(event.nativeEvent.data);
  }, []);

  return (
    <View
      pointerEvents="none"
      style={{
        position: 'absolute',
        top: -9999,
        left: -9999,
        width: 1,
        height: 1,
        opacity: 0.01,
      }}>
      <WebView
        key={reloadKey}
        ref={webViewRef}
        source={SANDBOX_SOURCE}
        originWhitelist={['*']}
        javaScriptEnabled={true}
        domStorageEnabled={true}
        androidLayerType="software"
        allowFileAccess={false}
        allowFileAccessFromFileURLs={false}
        allowUniversalAccessFromFileURLs={false}
        allowsFullscreenVideo={false}
        javaScriptCanOpenWindowsAutomatically={false}
        mediaPlaybackRequiresUserAction={true}
        thirdPartyCookiesEnabled={false}
        sharedCookiesEnabled={false}
        cacheEnabled={true}
        incognito={false}
        setSupportMultipleWindows={false}
        onMessage={onMessage}
        onShouldStartLoadWithRequest={request => {
          const url = request?.url || '';
          return (
            url === 'about:blank' ||
            url === 'https://provider-sandbox.invalid' ||
            url.startsWith(SANDBOX_ORIGIN)
          );
        }}
        onError={syntheticEvent => {
          console.warn('[ProviderSandboxHost] WebView error:', syntheticEvent?.nativeEvent);
          requestReload();
        }}
        onHttpError={syntheticEvent => {
          console.warn('[ProviderSandboxHost] WebView HTTP error:', syntheticEvent?.nativeEvent);
        }}
        onRenderProcessGone={handleRendererGone}
        onContentProcessDidTerminate={handleRendererGone}
        style={{ width: 1, height: 1 }}
      />
    </View>
  );
};

export default ProviderSandboxHost;
