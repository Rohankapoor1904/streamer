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

const ProviderSandboxHost = () => {
  const webViewRef = useRef(null);
  const [reloadKey, setReloadKey] = useState(0);

  const inject = useCallback((script) => {
    webViewRef.current?.injectJavaScript(script);
  }, []);

  const requestReload = useCallback(() => {
    sandboxBridge.handleReload();
    webViewRef.current?.reload();
  }, []);

  const handleRendererGone = useCallback(() => {
    sandboxBridge.handleReload();
    setReloadKey((k) => k + 1);
  }, []);

  useEffect(() => {
    sandboxBridge.register(inject, requestReload);
    return () => sandboxBridge.unregister();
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
        source={{ html: buildHtml(SANDBOX_RUNTIME), baseUrl: SANDBOX_ORIGIN }}
        originWhitelist={['*']}
        javaScriptEnabled={true}
        domStorageEnabled={true}
        androidLayerType="software"
        allowFileAccess={true}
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
            url.startsWith('https://provider-sandbox.invalid') ||
            url.startsWith('data:')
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
