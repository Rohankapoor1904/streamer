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
  markDomainResolved,
  suppressWaf,
} from '../utils/wafResolver';

const getHostname = (value) => {
  try {
    return new URL(value).hostname.toLowerCase();
  } catch (_) {
    return '';
  }
};

const isAllowedNavigation = (targetUrl, requestUrl) => {
  if (!targetUrl || targetUrl === 'about:blank' || targetUrl.startsWith('data:')) {
    return true;
  }
  const targetHost = getHostname(targetUrl);
  const requestHost = getHostname(requestUrl);
  if (!targetHost || !requestHost) return false;
  return targetHost === requestHost || targetHost.endsWith(`.${requestHost}`);
};

const GRAB_HTML_JS =
  '(function(){try{window.ReactNativeWebView.postMessage(JSON.stringify({__waf:true,html:document.documentElement.outerHTML}));}catch(e){}})(); true;';

// Background silent resolution timeout (ms) before either skipping or showing modal
const SILENT_ATTEMPT_TIMEOUT_MS = 4000;

const WafWebViewDialog = () => {
  const [requests, setRequests] = useState(() => useWafStore.getState().requests);
  const request = requests[0];

  useEffect(() => {
    return useWafStore.subscribe(newRequests => {
      setRequests(newRequests);
    });
  }, []);

  useEffect(() => {
    return () => {
      if (fallbackTimerRef.current) {
        clearTimeout(fallbackTimerRef.current);
        fallbackTimerRef.current = null;
      }
      useWafStore.getState().clear();
    };
  }, []);

  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const webViewRef = useRef(null);
  const settledRef = useRef(false);
  const htmlRef = useRef('');
  const pendingResolveRef = useRef(false);
  const fallbackTimerRef = useRef(null);
  const initialCookiesRef = useRef(new Set());
  const webViewReadyRef = useRef(false);

  const userAgent = pickUserAgent(request?.headers) || CLEAN_ANDROID_UA;

  // Reset state on request change
  useEffect(() => {
    settledRef.current = false;
    pendingResolveRef.current = false;
    htmlRef.current = '';
    setLoading(true);
    setShowModal(false);
    webViewReadyRef.current = false;
    initialCookiesRef.current = new Set();
    let cancelled = false;

    if (request) {
      (async () => {
        const cookieMap = await getCookies(request.url);
        if (!cancelled) {
          initialCookiesRef.current = new Set(
            Object.keys(cookieMap).filter(k => cookieMap[k] !== '')
          );
          webViewReadyRef.current = true;
        }
      })();
    }
  }, [request?.id]);

  const finalizeResolve = useCallback(
    async (req) => {
      if (fallbackTimerRef.current) {
        clearTimeout(fallbackTimerRef.current);
        fallbackTimerRef.current = null;
      }
      try {
        const cookieMap = await getCookies(req.url);
        await saveCookies(req.url, cookieMap);
        markDomainResolved(req.url);
        const cookies = buildCookieString(cookieMap);
        console.log(`[WafWebViewDialog] Resolved WAF silently/interactively for ${req.url} with ${Object.keys(cookieMap).length} cookies`);
        const result = {
          data: htmlRef.current,
          cookies,
          cookie: cookies,
          cookieMap,
          url: req.url,
          userAgent,
        };
        req.resolve(result);
      } catch (e) {
        req.reject(
          e instanceof Error ? e : new Error('Failed to read page response')
        );
      } finally {
        setShowModal(false);
        useWafStore.getState().remove(req.id);
      }
    },
    [userAgent]
  );

  const cancel = useCallback(() => {
    if (!request || settledRef.current) return;
    settledRef.current = true;
    if (fallbackTimerRef.current) {
      clearTimeout(fallbackTimerRef.current);
      fallbackTimerRef.current = null;
    }
    // Mark domain blocked and suppress future modals for 5 minutes
    markDomainBlocked(request.url, 5 * 60 * 1000);
    suppressWaf(2 * 60 * 1000);
    console.log(`[WafWebViewDialog] WAF challenge cancelled for ${request.url}`);
    setShowModal(false);
    request.reject(new Error('WAF_DIALOG_CANCELLED'));
    useWafStore.getState().remove(request.id);
  }, [request]);

  const resolveWithPage = useCallback(() => {
    if (!request || settledRef.current) return;
    settledRef.current = true;
    const req = request;
    pendingResolveRef.current = true;
    webViewRef.current?.injectJavaScript(GRAB_HTML_JS);
    fallbackTimerRef.current = setTimeout(() => {
      if (pendingResolveRef.current) {
        pendingResolveRef.current = false;
        finalizeResolve(req);
      }
    }, 1000);
  }, [request, finalizeResolve]);

  const onMessage = useCallback(
    (event) => {
      try {
        const msg = JSON.parse(event.nativeEvent.data);
        if (msg && msg.__waf && typeof msg.html === 'string') {
          htmlRef.current = msg.html;
          if (pendingResolveRef.current && request) {
            pendingResolveRef.current = false;
            finalizeResolve(request);
          }
        }
      } catch (_) {}
    },
    [request, finalizeResolve]
  );

  // Background auto-detection of clearance cookie (polls every 800ms)
  useEffect(() => {
    const cookieName = request?.waitForCookie || 'cf_clearance';
    const url = request?.url;
    if (!url) return;
    let cancelled = false;

    const poll = async () => {
      if (cancelled || settledRef.current || !webViewReadyRef.current) return;
      const cookieMap = await getCookies(url);
      if (
        cookieMap[cookieName] &&
        !initialCookiesRef.current.has(cookieName)
      ) {
        console.log(`[WafWebViewDialog] Silent background solver detected "${cookieName}" -> auto resolving`);
        resolveWithPage();
      }
    };

    poll();
    const interval = setInterval(poll, 800);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [request?.id, request?.waitForCookie, request?.url, resolveWithPage]);

  // Silent Mode Transition Timer:
  // If background resolution does not auto-solve in 4 seconds:
  // - If it's a background crawl/search -> silently drop it (0 user disruption)
  // - If it's an explicit interactive request -> show the modal dialog
  useEffect(() => {
    if (!request) return;
    const silentTimer = setTimeout(() => {
      if (settledRef.current) return;
      if (request.isBackground) {
        console.log(`[WafWebViewDialog] Background crawl WAF challenge unresolvable silently for ${request.url}. Silently skipping without modal.`);
        cancel();
      } else {
        console.log(`[WafWebViewDialog] Interactive WAF challenge requires user input. Showing modal for ${request.url}`);
        setShowModal(true);
      }
    }, SILENT_ATTEMPT_TIMEOUT_MS);

    return () => clearTimeout(silentTimer);
  }, [request?.id, request?.isBackground, cancel]);

  // Back button cancels dialog
  useEffect(() => {
    if (!request || !showModal) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      cancel();
      return true;
    });
    return () => sub.remove();
  }, [request, showModal, cancel]);

  // Optional hard timeout
  useEffect(() => {
    if (!request?.timeoutMs) return;
    const timer = setTimeout(() => cancel(), request.timeoutMs);
    return () => clearTimeout(timer);
  }, [request, cancel]);

  if (!request) return null;

  // The WebView element that stays mounted in background or inside modal
  const webViewElement = (
    <WebView
      ref={webViewRef}
      source={{ uri: request.url, headers: request.headers }}
      userAgent={userAgent}
      javaScriptEnabled={true}
      domStorageEnabled={true}
      thirdPartyCookiesEnabled={true}
      sharedCookiesEnabled={true}
      originWhitelist={['https://*', 'http://*']}
      onShouldStartLoadWithRequest={(navigationRequest) =>
        isAllowedNavigation(navigationRequest.url, request.url)
      }
      injectedJavaScript={GRAB_HTML_JS}
      onMessage={onMessage}
      onLoadStart={() => setLoading(true)}
      onLoadEnd={() => {
        setLoading(false);
        webViewRef.current?.injectJavaScript(GRAB_HTML_JS);
      }}
      style={showModal ? styles.visibleWebView : styles.hiddenWebView}
    />
  );

  // If not elevated to interactive modal, render WebView invisibly in background (Headless Solver)
  if (!showModal) {
    return (
      <View pointerEvents="none" style={styles.headlessContainer}>
        {webViewElement}
      </View>
    );
  }

  // Interactive Modal UI (only shown if silent background attempt couldn't auto-resolve)
  return (
    <Modal
      animationType="fade"
      visible={true}
      transparent={true}
      onRequestClose={cancel}>
      <View style={styles.overlay}>
        <View style={styles.container}>
          {/* Header */}
          <View style={styles.header}>
            <View style={{ flex: 1, paddingRight: 8 }}>
              <Text style={styles.title} numberOfLines={1}>
                {request.title || 'Security Verification'}
              </Text>
              <Text style={styles.subtitle} numberOfLines={2}>
                {request.description ||
                  'Complete the challenge below, then tap Done.'}
              </Text>
            </View>
            <TouchableOpacity onPress={cancel} style={{ padding: 4 }}>
              <MaterialIcons name="close" size={24} color="#c1c4c9" />
            </TouchableOpacity>
          </View>

          {/* Interactive WebView */}
          <View style={{ flex: 1 }}>
            {webViewElement}
            {loading && (
              <View style={[StyleSheet.absoluteFill, styles.loadingContainer]}>
                <ActivityIndicator size="large" color="#E50914" />
              </View>
            )}
          </View>

          {/* Footer */}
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
  headlessContainer: {
    position: 'absolute',
    top: -9999,
    left: -9999,
    width: 360,
    height: 640,
    opacity: 0,
    zIndex: -1,
  },
  hiddenWebView: {
    width: 360,
    height: 640,
  },
  visibleWebView: {
    flex: 1,
  },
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
    borderRadius: 999,
    borderCurve: 'continuous',
    backgroundColor: 'rgba(255,255,255,0.12)',
  },
  reloadText: {
    color: '#FFFFFF',
    fontSize: 14,
  },
  doneBtn: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 999,
    borderCurve: 'continuous',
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
