import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Modal,
  View,
  TouchableOpacity,
  ActivityIndicator,
  BackHandler,
  Text,
  StyleSheet,
} from 'react-native';
import { WebView } from 'react-native-webview';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useWafStore } from '../utils/wafStore';
import {
  buildCookieString,
  getCookies,
  saveCookies,
  pickUserAgent,
} from '../utils/cookieManager';
import {
  CLEAN_ANDROID_UA,
  markDomainBlocked,
  suppressWaf,
} from '../utils/wafResolver';

const GRAB_HTML_AND_COOKIES_JS = `
(function(){
  try {
    var rawCookies = document.cookie || '';
    var cookieMap = {};
    if (rawCookies) {
      rawCookies.split(';').forEach(function(pair) {
        var parts = pair.split('=');
        if (parts.length >= 2) {
          cookieMap[parts[0].trim()] = parts.slice(1).join('=').trim();
        }
      });
    }
    var html = document.documentElement.outerHTML || '';
    var isBlocked = html.includes('Sorry, you have been blocked') ||
                    html.includes('Why have I been blocked?') ||
                    html.includes('You are unable to access') ||
                    html.includes('error-code="1020"') ||
                    html.includes('cf-error-details') ||
                    html.includes('Access denied');
    window.ReactNativeWebView.postMessage(JSON.stringify({
      __waf: true,
      html: html,
      cookieMap: cookieMap,
      isBlocked: isBlocked
    }));
  } catch(e){}
})(); true;
`;

const WafWebViewDialog = () => {
  const [requests, setRequests] = useState(() => useWafStore.getState().requests);
  const request = requests[0];

  useEffect(() => {
    return useWafStore.subscribe(newRequests => {
      setRequests(newRequests);
    });
  }, []);

  const [loading, setLoading] = useState(true);
  const webViewRef = useRef(null);
  const settledRef = useRef(false);
  const htmlRef = useRef('');
  const capturedCookiesRef = useRef({});
  const pendingResolveRef = useRef(false);
  const fallbackTimerRef = useRef(null);
  const initialCookiesRef = useRef({});
  const webViewReadyRef = useRef(false);

  const userAgent = pickUserAgent(request?.headers) || CLEAN_ANDROID_UA;

  useEffect(() => {
    settledRef.current = false;
    pendingResolveRef.current = false;
    htmlRef.current = '';
    capturedCookiesRef.current = {};
    setLoading(true);
    webViewReadyRef.current = false;
    initialCookiesRef.current = {};
    let cancelled = false;

    if (request) {
      (async () => {
        const cookieMap = await getCookies(request.url);
        if (!cancelled) {
          initialCookiesRef.current = cookieMap;
          webViewReadyRef.current = true;
        }
      })();
    }
  }, [request?.id]);

  const finalizeResolve = useCallback(async (req) => {
    if (fallbackTimerRef.current) {
      clearTimeout(fallbackTimerRef.current);
      fallbackTimerRef.current = null;
    }
    try {
      const storedMap = await getCookies(req.url);
      const mergedMap = { ...storedMap, ...capturedCookiesRef.current };
      await saveCookies(req.url, mergedMap);

      const cookiesStr = buildCookieString(mergedMap);
      const result = {
        data: htmlRef.current,
        cookies: cookiesStr,
        cookieMap: mergedMap,
        url: req.url,
        userAgent,
      };
      req.resolve(result);
    } catch (e) {
      req.reject(e instanceof Error ? e : new Error('Failed to read page response'));
    } finally {
      useWafStore.getState().remove(req.id);
    }
  }, [userAgent]);

  const cancel = useCallback(() => {
    if (!request || settledRef.current) return;
    settledRef.current = true;
    if (fallbackTimerRef.current) {
      clearTimeout(fallbackTimerRef.current);
      fallbackTimerRef.current = null;
    }
    // Mark domain blocked and suppress future modals for 2 minutes
    markDomainBlocked(request.url, 5 * 60 * 1000);
    suppressWaf(2 * 60 * 1000);
    request.reject(new Error('WAF_DIALOG_CANCELLED'));
    useWafStore.getState().remove(request.id);
  }, [request]);

  const resolveWithPage = useCallback(() => {
    if (!request || settledRef.current) return;
    settledRef.current = true;
    const req = request;
    pendingResolveRef.current = true;
    webViewRef.current?.injectJavaScript(GRAB_HTML_AND_COOKIES_JS);
    fallbackTimerRef.current = setTimeout(() => {
      if (pendingResolveRef.current) {
        pendingResolveRef.current = false;
        finalizeResolve(req);
      }
    }, 1000);
  }, [request, finalizeResolve]);

  const onMessage = useCallback((event) => {
    try {
      const msg = JSON.parse(event.nativeEvent.data);
      if (msg && msg.__waf) {
        if (msg.isBlocked) {
          console.log(`[WafWebViewDialog] Detected permanent block page for ${request?.url} -> auto closing`);
          cancel();
          return;
        }
        if (typeof msg.html === 'string') htmlRef.current = msg.html;
        if (msg.cookieMap && typeof msg.cookieMap === 'object') {
          capturedCookiesRef.current = { ...capturedCookiesRef.current, ...msg.cookieMap };
          if (request?.url) saveCookies(request.url, msg.cookieMap);
        }
        if (pendingResolveRef.current && request) {
          pendingResolveRef.current = false;
          finalizeResolve(request);
        }
      }
    } catch (_) {}
  }, [request, finalizeResolve, cancel]);

  useEffect(() => {
    const cookieName = request?.waitForCookie;
    const url = request?.url;
    if (!cookieName || !url) return;
    let cancelled = false;

    const poll = async () => {
      if (cancelled || settledRef.current || !webViewReadyRef.current) return;
      const cookieMap = await getCookies(url);
      if (cookieMap[cookieName] && cookieMap[cookieName] !== initialCookiesRef.current[cookieName]) {
        resolveWithPage();
      }
    };

    poll();
    const interval = setInterval(poll, 1000);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [request?.id, request?.waitForCookie, request?.url, resolveWithPage]);

  useEffect(() => {
    if (!request) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      cancel();
      return true;
    });
    return () => sub.remove();
  }, [request, cancel]);

  if (!request) return null;

  return (
    <Modal
      animationType="slide"
      visible={true}
      transparent={true}
      onRequestClose={cancel}>
      <View style={styles.overlay}>
        <View style={styles.container}>
          {/* Header matching vega-app-main design */}
          <View style={styles.header}>
            <View style={{ flex: 1, paddingRight: 8 }}>
              <Text style={styles.title} numberOfLines={1}>
                {request.title || 'Solve the captcha below and click done'}
              </Text>
              <Text style={styles.subtitle} numberOfLines={2}>
                {request.description || 'Required to bypass anti-bot protection.'}
              </Text>
            </View>
            <TouchableOpacity onPress={cancel} style={{ padding: 4 }}>
              <MaterialIcons name="close" size={24} color="#c1c4c9" />
            </TouchableOpacity>
          </View>

          {/* Interactive WebView */}
          <View style={{ flex: 1 }}>
            <WebView
              ref={webViewRef}
              source={{ uri: request.url, headers: request.headers }}
              userAgent={userAgent}
              javaScriptEnabled={true}
              domStorageEnabled={true}
              thirdPartyCookiesEnabled={true}
              sharedCookiesEnabled={true}
              originWhitelist={['*']}
              injectedJavaScript={GRAB_HTML_AND_COOKIES_JS}
              onMessage={onMessage}
              onLoadStart={() => setLoading(true)}
              onLoadEnd={() => {
                setLoading(false);
                webViewRef.current?.injectJavaScript(GRAB_HTML_AND_COOKIES_JS);
              }}
            />
            {loading && (
              <View style={[StyleSheet.absoluteFill, styles.loadingContainer]}>
                <ActivityIndicator size="large" color="#E50914" />
              </View>
            )}
          </View>

          {/* Footer matching vega-app-main design */}
          <View style={styles.footer}>
            <TouchableOpacity
              onPress={() => webViewRef.current?.reload()}
              style={styles.reloadBtn}>
              <Text style={styles.reloadText}>Reload</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={resolveWithPage}
              style={styles.doneBtn}>
              <Text style={styles.doneText}>Done</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.75)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  },
  container: {
    backgroundColor: '#1E1E24',
    borderRadius: 16,
    overflow: 'hidden',
    width: '100%',
    height: '82%',
    maxWidth: 560,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#2D2D35',
  },
  title: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },
  subtitle: {
    color: '#9CA3AF',
    fontSize: 12,
    marginTop: 2,
  },
  loadingContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.4)',
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderTopWidth: 1,
    borderTopColor: '#2D2D35',
  },
  reloadBtn: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 8,
    backgroundColor: 'rgba(255,255,255,0.12)',
  },
  reloadText: {
    color: '#FFFFFF',
    fontSize: 14,
  },
  doneBtn: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 8,
    backgroundColor: '#E50914',
    alignItems: 'center',
  },
  doneText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
});

export default WafWebViewDialog;
