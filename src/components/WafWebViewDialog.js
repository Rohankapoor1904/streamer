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
  clearSiteCookies,
  getCookieObjects,
  getCookies,
  setCookieString,
  pickUserAgent,
} from '../utils/cookieManager';
import {
  ensureJarHydrated,
  getJarCookieHeader,
  isPublicSuffix,
  providerAuthor,
  storeJarCookies,
} from '../lib/sandbox/providerCookieJar';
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
  if (!targetUrl || targetUrl === 'about:blank') {
    return true;
  }
  if (targetUrl.startsWith('data:')) {
    return false;
  }
  const targetHost = getHostname(targetUrl);
  const requestHost = getHostname(requestUrl);
  if (!targetHost || !requestHost) return false;
  if (targetHost === requestHost) return true;
  if (isPublicSuffix(requestHost)) return false;
  return targetHost.endsWith(`.${requestHost}`);
};

const makeGrabHtmlJs = (nonce) =>
  `(function(){try{window.ReactNativeWebView.postMessage(JSON.stringify({__waf:true,nonce:${JSON.stringify(nonce)},html:document.documentElement.outerHTML}));}catch(e){}})(); true;`;

// Silent resolution timeouts before either completing silently or escalating
const SILENT_ATTEMPT_TIMEOUT_MS = 4000;
const SILENT_BACKGROUND_TIMEOUT_MS = 8000;

const isChallengeHtml = (html) => {
  if (!html || typeof html !== 'string') return true;
  if (/just a moment|checking your browser|cf-browser-verification|challenge-platform|attention required!?\s*\|?\s*cloudflare|verify you are human/i.test(html)) {
    return true;
  }
  return html.trim().length < 200;
};

const WafWebViewDialog = () => {
  const [requests, setRequests] = useState(() => useWafStore.getState().requests);
  const request = requests[0];

  useEffect(() => {
    return useWafStore.subscribe(newRequests => {
      setRequests(newRequests);
    });
  }, []);

  const activeRequestRef = useRef(null);
  activeRequestRef.current = request || null;

  useEffect(() => {
    return () => {
      if (fallbackTimerRef.current) {
        clearTimeout(fallbackTimerRef.current);
        fallbackTimerRef.current = null;
      }
      if (activeRequestRef.current?.url) {
        void clearSiteCookies(activeRequestRef.current.url).catch(() => {});
      }
      useWafStore.getState().clear();
    };
  }, []);

  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [prepared, setPrepared] = useState(false);
  const webViewRef = useRef(null);
  const settledRef = useRef(false);
  const htmlRef = useRef('');
  const pendingResolveRef = useRef(false);
  const fallbackTimerRef = useRef(null);
  const settleTimerRef = useRef(null);
  const initialCookiesRef = useRef({});
  const webViewReadyRef = useRef(false);
  const wafNonceRef = useRef('');

  const userAgent = pickUserAgent(request?.headers) || CLEAN_ANDROID_UA;

  // Reset state on request change and isolate WebView cookies to the requesting author
  useEffect(() => {
    settledRef.current = false;
    pendingResolveRef.current = false;
    htmlRef.current = '';
    setLoading(true);
    setShowModal(false);
    setPrepared(false);
    if (settleTimerRef.current) {
      clearTimeout(settleTimerRef.current);
      settleTimerRef.current = null;
    }
    webViewReadyRef.current = false;
    initialCookiesRef.current = {};
    wafNonceRef.current = `${Date.now()}_${Math.random().toString(36).slice(2, 12)}`;
    let cancelled = false;

    if (request) {
      (async () => {
        const author = providerAuthor(request.author);
        await ensureJarHydrated(author);
        await clearSiteCookies(request.url).catch(() => {});
        const seed = getJarCookieHeader(author, request.url);
        if (seed) {
          await setCookieString(request.url, seed).catch(() => {});
        }
        const cookieMap = await getCookies(request.url);
        if (!cancelled) {
          initialCookiesRef.current = { ...cookieMap };
          webViewReadyRef.current = true;
          setPrepared(true);
        }
      })();
    }

    return () => {
      cancelled = true;
      if (settleTimerRef.current) {
        clearTimeout(settleTimerRef.current);
        settleTimerRef.current = null;
      }
    };
  }, [request?.id, request?.author, request?.url]);

  const finalizeResolve = useCallback(
    async (req) => {
      if (fallbackTimerRef.current) {
        clearTimeout(fallbackTimerRef.current);
        fallbackTimerRef.current = null;
      }
      try {
        const [cookieObjects, cookieMap] = await Promise.all([
          getCookieObjects(req.url),
          getCookies(req.url),
        ]);
        let host = '';
        try {
          host = new URL(req.url).hostname;
        } catch (_) {}
        const author = providerAuthor(req.author);
        storeJarCookies(
          author,
          req.url,
          cookieObjects.map((cookie) => {
            const expires = cookie?.expires ? Date.parse(cookie.expires) : NaN;
            return {
              name: cookie.name,
              value: cookie.value,
              domain: cookie.domain || host,
              path: cookie.path,
              secure: cookie.secure,
              expiresAt: Number.isNaN(expires) ? null : expires,
            };
          }),
        );
        markDomainResolved(req.url, author);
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
        await clearSiteCookies(req.url).catch(() => {});
        setShowModal(false);
        useWafStore.getState().remove(req.id);
      }
    },
    [userAgent]
  );

  const cancel = useCallback((silentTimeout = false) => {
    if (!request || settledRef.current) return;
    const isSilentTimeout = silentTimeout === true;
    settledRef.current = true;
    if (fallbackTimerRef.current) {
      clearTimeout(fallbackTimerRef.current);
      fallbackTimerRef.current = null;
    }
    if (settleTimerRef.current) {
      clearTimeout(settleTimerRef.current);
      settleTimerRef.current = null;
    }
    if (isSilentTimeout) {
      // Background auto-solver could not clear this domain within the quiet window;
      // cool down just this host briefly without globally suppressing unrelated sites.
      markDomainBlocked(request.url, 60 * 1000);
    } else {
      // User dismissed an interactive challenge — back off both this domain and dialogs.
      markDomainBlocked(request.url, 5 * 60 * 1000);
      suppressWaf(2 * 60 * 1000);
    }
    console.log(`[WafWebViewDialog] WAF challenge cancelled (${isSilentTimeout ? 'background timeout' : 'user/hard cancel'}) for ${request.url}`);
    setShowModal(false);
    void clearSiteCookies(request.url).catch(() => {});
    request.reject(new Error('WAF_DIALOG_CANCELLED'));
    useWafStore.getState().remove(request.id);
  }, [request]);

  const resolveWithPage = useCallback(() => {
    if (!request || settledRef.current) return;
    settledRef.current = true;
    if (settleTimerRef.current) {
      clearTimeout(settleTimerRef.current);
      settleTimerRef.current = null;
    }
    const req = request;
    pendingResolveRef.current = true;
    webViewRef.current?.injectJavaScript(makeGrabHtmlJs(wafNonceRef.current));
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
        if (msg && msg.__waf) {
          if (
            request?.injectedJavaScript &&
            (msg.data !== undefined || msg.token !== undefined)
          ) {
            if (!settledRef.current && request) {
              settledRef.current = true;
              const payload = msg.data !== undefined ? msg.data : msg.token;
              htmlRef.current =
                typeof payload === 'string'
                  ? payload
                  : JSON.stringify(payload);
              finalizeResolve(request);
            }
            return;
          }
          if (typeof msg.html === 'string' && msg.nonce === wafNonceRef.current) {
            htmlRef.current = msg.html;
            if (pendingResolveRef.current && request) {
              pendingResolveRef.current = false;
              finalizeResolve(request);
            } else if (
              !settledRef.current &&
              request &&
              !request.waitForCookie &&
              !isChallengeHtml(msg.html)
            ) {
              if (settleTimerRef.current) clearTimeout(settleTimerRef.current);
              settleTimerRef.current = setTimeout(() => {
                settleTimerRef.current = null;
                resolveWithPage();
              }, 500);
            }
          }
        }
      } catch (_) {}
    },
    [request, finalizeResolve, resolveWithPage]
  );

  // Background auto-detection of clearance cookie (polls every 800ms)
  useEffect(() => {
    const cookieName = request?.waitForCookie || 'cf_clearance';
    const url = request?.url;
    if (!url) return;
    let cancelled = false;

    let polling = false;
    const poll = async () => {
      if (cancelled || polling || settledRef.current || !webViewReadyRef.current) return;
      polling = true;
      try {
        const cookieMap = await getCookies(url);
        const currentVal = cookieMap?.[cookieName];
        const initialVal = initialCookiesRef.current[cookieName];
        if (currentVal && (!initialVal || currentVal !== initialVal)) {
          console.log(`[WafWebViewDialog] Silent background solver detected "${cookieName}" -> auto resolving`);
          resolveWithPage();
        }
      } catch (_) {
        // Cookie read can fail mid-navigation; retry on the next tick.
      } finally {
        polling = false;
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
  // Run silently in the background WebView up to the quiet window:
  // - If it's a background request -> cleanly drop without showing any modal
  // - If explicitly marked interactive (isBackground === false) -> present modal
  useEffect(() => {
    if (!request) return;
    const waitMs = request.isBackground ? SILENT_BACKGROUND_TIMEOUT_MS : SILENT_ATTEMPT_TIMEOUT_MS;
    const silentTimer = setTimeout(() => {
      if (settledRef.current) return;
      if (request.isBackground) {
        console.log(`[WafWebViewDialog] Background WAF challenge did not settle for ${request.url}; skipping silently.`);
        cancel(true);
      } else {
        console.log(`[WafWebViewDialog] Interactive WAF challenge requires user input. Showing modal for ${request.url}`);
        setShowModal(true);
      }
    }, waitMs);

    return () => clearTimeout(silentTimer);
  }, [request?.id, request?.isBackground, request?.url, cancel]);

  // Back button cancels dialog
  useEffect(() => {
    if (!request || !showModal) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      cancel(false);
      return true;
    });
    return () => sub.remove();
  }, [request, showModal, cancel]);

  // Optional hard timeout
  useEffect(() => {
    if (!request?.timeoutMs) return;
    const timer = setTimeout(() => cancel(Boolean(request.isBackground)), request.timeoutMs);
    return () => clearTimeout(timer);
  }, [request, cancel]);

  if (!request) return null;

  // The WebView element that stays mounted once prepared for the active author's jar
  const webViewElement = prepared ? (
    <WebView
      ref={webViewRef}
      source={{ uri: request.url, headers: request.headers }}
      userAgent={userAgent}
      javaScriptEnabled={true}
      domStorageEnabled={true}
      thirdPartyCookiesEnabled={true}
      sharedCookiesEnabled={false}
      originWhitelist={['https://*', 'http://*']}
      onShouldStartLoadWithRequest={(navigationRequest) =>
        isAllowedNavigation(navigationRequest.url, request.url)
      }
      injectedJavaScript={
        request.injectedJavaScript
          ? `${request.injectedJavaScript};\n${makeGrabHtmlJs(wafNonceRef.current)}`
          : makeGrabHtmlJs(wafNonceRef.current)
      }
      onMessage={onMessage}
      onLoadStart={() => {
        setLoading(true);
        if (settleTimerRef.current) {
          clearTimeout(settleTimerRef.current);
          settleTimerRef.current = null;
        }
      }}
      onLoadEnd={() => {
        setLoading(false);
        if (request.injectedJavaScript) {
          webViewRef.current?.injectJavaScript(`${request.injectedJavaScript};\n true;`);
        }
        webViewRef.current?.injectJavaScript(makeGrabHtmlJs(wafNonceRef.current));
      }}
      onError={() => {
        if (request.isBackground && !settledRef.current) {
          console.log(`[WafWebViewDialog] WebView network error in background for ${request.url}; failing fast.`);
          cancel(true);
        }
      }}
      onHttpError={(syntheticEvent) => {
        const statusCode = syntheticEvent?.nativeEvent?.statusCode;
        if (
          request.isBackground &&
          !settledRef.current &&
          typeof statusCode === 'number' &&
          statusCode >= 400 &&
          statusCode !== 403 &&
          statusCode !== 429 &&
          statusCode !== 503
        ) {
          console.log(`[WafWebViewDialog] WebView HTTP ${statusCode} in background for ${request.url}; failing fast.`);
          cancel(true);
        }
      }}
      style={showModal ? styles.visibleWebView : styles.hiddenWebView}
    />
  ) : null;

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
      onRequestClose={() => cancel(false)}>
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
            <TouchableOpacity onPress={() => cancel(false)} style={{ padding: 4 }}>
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
