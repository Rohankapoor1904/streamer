import React, { useEffect, useRef, useState } from 'react';
import { Audio, InterruptionModeIOS, InterruptionModeAndroid } from 'expo-av';
import { Platform, NativeModules, AppState, DeviceEventEmitter } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import AppNavigator from './src/navigation/AppNavigator';
import ErrorBoundary from './src/components/ErrorBoundary';
import WafWebViewDialog from './src/components/WafWebViewDialog';
import ProviderSandboxHost from './src/components/ProviderSandboxHost';
import { markGatewayReady, startGatewayHealthPolling, verifyAndRestartPolling, stopGatewayHealthPolling } from './src/utils/GatewayReady';
import { readSavedUploadLimit } from './src/utils/gatewayConfig';
import { checkNewEpisodesForLikedSeries } from './src/utils/episodeNotifications';
import { hydrateUiLanguage } from './src/utils/i18n';
import { hydrateProfiles } from './src/utils/profiles';
import { prefetchStartupCatalog } from './src/utils/cinemeta';
import { hydrateTmdbApiKey } from './src/config/tmdb';
import { sandboxBridge } from './src/lib/sandbox/sandboxBridge';
import { useWafStore } from './src/utils/wafStore';
import { useFonts } from 'expo-font';
import { Inter_400Regular } from '@expo-google-fonts/inter/400Regular';
import { Inter_500Medium } from '@expo-google-fonts/inter/500Medium';
import { Inter_600SemiBold } from '@expo-google-fonts/inter/600SemiBold';
import { Inter_700Bold } from '@expo-google-fonts/inter/700Bold';
import { Inter_800ExtraBold } from '@expo-google-fonts/inter/800ExtraBold';

const GATEWAY_HOST_KEY = '@adm_gateway_host_v1';
const EMBEDDED_GATEWAY_HOST = '127.0.0.1:3045';

// Global guard so Node.js runtime is started at most once per app process lifetime.
let _nodeStarted = false;

export default function App() {
  const [fontsLoaded, fontError] = useFonts({
    'Inter-Regular': Inter_400Regular,
    'Inter-Medium': Inter_500Medium,
    'Inter-SemiBold': Inter_600SemiBold,
    'Inter-Bold': Inter_700Bold,
    'Inter-ExtraBold': Inter_800ExtraBold,
  });

  if (fontError) {
    console.warn('[App] Font loading error, using system fonts fallback:', fontError);
  }

  const readySubRef = useRef(null);
  const errSubRef = useRef(null);
  const statusSubRef = useRef(null);
  const stoppedSubRef = useRef(null);
  // Defer Chromium WebView initialization out of cold boot to save ~900ms main-thread block.
  const [sandboxMounted, setSandboxMounted] = useState(false);
  const [wafMounted, setWafMounted] = useState(() => Boolean(useWafStore?.getState?.().requests?.length));

  useEffect(() => {
    if (Platform.OS !== 'android' && Platform.OS !== 'ios') return;
    // Warm Discover feeds, custom TMDB key, & onboarding state from AsyncStorage concurrently during boot.
    void hydrateTmdbApiKey();
    prefetchStartupCatalog('movie').catch(() => {});

    sandboxBridge.setDemandHandler(() => setSandboxMounted(true));
    const wafUnsub = typeof useWafStore?.subscribe === 'function'
      ? useWafStore.subscribe((reqs) => {
          if (Array.isArray(reqs) && reqs.length > 0) setWafMounted(true);
        })
      : null;
    // Configure audio mode early so playback (in-app or external) works reliably
    (async () => {
      try {
        await Audio.setAudioModeAsync({
          allowsRecordingIOS: false,
          interruptionModeIOS: InterruptionModeIOS.DoNotMix,
          playsInSilentModeIOS: true,
          staysActiveInBackground: false,
          interruptionModeAndroid: InterruptionModeAndroid.DoNotMix,
          shouldDuckAndroid: true,
          playThroughEarpieceAndroid: false,
        });
      } catch (_) {
        // ignore if expo-av not available or fails
      }
    })();

    // Defer initial health polling and heavy subsystems until after Discover renders & reveals.
    // Calling RN fetch() during cold launch initializes Android OkHttp ForwardingCookieHandler
    // -> CookieManager.getInstance() -> WebViewFactory (~750ms Chromium UI thread stall).
    const startInitialGatewayHealthPolling = async () => {
      try {
        const stored = await AsyncStorage.getItem(GATEWAY_HOST_KEY);
        if (stored) {
          const cleaned = stored.trim().replace(/^https?:\/\//i, '').split('/')[0];
          const [host, rawPort] = cleaned.split(':');
          const port = Number(rawPort);
          if (host && Number.isInteger(port) && port > 0) {
            startGatewayHealthPolling(host, port);
            return;
          }
        }
      } catch (_) {}
      startGatewayHealthPolling('127.0.0.1', 3045);
    };

    // When the app comes back to the foreground, verify the gateway is still
    // alive. If the OS killed the Node process while backgrounded, reset the
    // stale _ready flag so VLC waits properly instead of getting "connection
    // refused" immediately after the user returns to the app.
    const appStateSub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        try {
          const node = require('nodejs-mobile-react-native');
          if (node && node.channel) {
            node.channel.send(JSON.stringify({ type: 'gatewayStart' }));
          }
        } catch (_) {}
        verifyAndRestartPolling();
      } else if (nextState === 'background') {
        stopGatewayHealthPolling();
      }
    });

    // Wait until Discover renders & splash exits (or fallback timer for onboarding) before booting
    // heavy Chromium WebView sandbox and libnode/WebTorrent engines cleanly in the background.
    let healthBootTimer = null;
    let nodeBootTimer = null;
    let sandboxBootTimer = null;
    let fallbackTimer = null;
    let heavyBootScheduled = false;
    const scheduleDeferredSubsystems = (delayBaseMs = 2000) => {
      if (heavyBootScheduled) return;
      heavyBootScheduled = true;
      void hydrateUiLanguage();
      void hydrateProfiles();
      healthBootTimer = setTimeout(() => {
        void startInitialGatewayHealthPolling();
      }, Math.min(1100, delayBaseMs));
      nodeBootTimer = setTimeout(() => {
        startNodeGateway().catch((err) => {
          console.warn('[Gateway] unhandled startup error:', err?.message || err);
        });
        void checkNewEpisodesForLikedSeries();
      }, delayBaseMs);
      // Defer Chromium WebView warmup well past initial Discover settle; demandHandler wakes it early if needed.
      sandboxBootTimer = setTimeout(() => {
        setSandboxMounted(true);
      }, delayBaseMs + 2500);
    };

    const discoverSub = DeviceEventEmitter.addListener('DiscoverContentReady', () => {
      clearTimeout(fallbackTimer);
      scheduleDeferredSubsystems(2000);
    });
    fallbackTimer = setTimeout(() => {
      scheduleDeferredSubsystems(100);
    }, 6000);

    return () => {
      sandboxBridge.setDemandHandler(null);
      wafUnsub?.();
      discoverSub?.remove?.();
      if (fallbackTimer) clearTimeout(fallbackTimer);
      if (healthBootTimer) clearTimeout(healthBootTimer);
      if (sandboxBootTimer) clearTimeout(sandboxBootTimer);
      if (nodeBootTimer) clearTimeout(nodeBootTimer);
      appStateSub.remove();
      try { readySubRef.current?.remove?.(); } catch (_) { }
      try { errSubRef.current?.remove?.(); } catch (_) { }
      try { statusSubRef.current?.remove?.(); } catch (_) { }
      try { stoppedSubRef.current?.remove?.(); } catch (_) { }
    };
  }, []);

  const startNodeGateway = async () => {
    try {
    let node = null;
    try {
      // Dynamic require prevents Metro from crashing if the native module is absent.
      node = require('nodejs-mobile-react-native');
    } catch (err) {
      console.warn('[Gateway] nodejs-mobile-react-native unavailable:', err?.message || err);
      return;
    }

    if (!node || typeof node.start !== 'function') {
      console.warn('[Gateway] nodejs-mobile module incomplete');
      return;
    }

    // Always (re-)attach channel listeners on mount even if _nodeStarted is already true
    // (cleanup removes listeners on unmount), BEFORE calling start() on cold boot.
    if (node.channel) {
      try {
        try { readySubRef.current?.remove?.(); } catch (_) { }
        try { errSubRef.current?.remove?.(); } catch (_) { }
        try { statusSubRef.current?.remove?.(); } catch (_) { }
        try { stoppedSubRef.current?.remove?.(); } catch (_) { }

        readySubRef.current = node.channel.addListener('gatewayReady', async (payload) => {
          const host = payload?.host || '127.0.0.1';
          const port = Number(payload?.port) || 3045;
          try {
            await AsyncStorage.setItem(GATEWAY_HOST_KEY, `${host}:${port}`);
          } catch (_) { }
          // Signal all waiting handlePlay() callers that the gateway is live.
          markGatewayReady(host, port);
          console.log(`[Gateway] Ready at ${host}:${port}`);
        });

        errSubRef.current = node.channel.addListener('gatewayError', (payload) => {
          const msg = payload?.message || payload;
          const retry = payload?.retryCount ?? 0;
          const maxR = payload?.maxRetries ?? 4;
          if (payload?.willRetry) {
            console.warn(`[Gateway] Error (attempt ${retry}/${maxR}): ${msg} — auto-retrying…`);
          } else {
            console.warn(`[Gateway] Failed after ${retry} attempts: ${msg}`);
          }
        });

        // When we query the Node side with { type: 'gatewayStatus' } (below),
        // it replies with this event. If the gateway was already running before
        // App mounted, 'gatewayReady' won't re-fire, so check the status
        // response and mark ready immediately — fast path on cold hot-reload.
        statusSubRef.current = node.channel.addListener('gatewayStatus', (payload) => {
          if (payload?.running) {
            const host = payload?.host || '127.0.0.1';
            const port = Number(payload?.port) || 3045;
            markGatewayReady(host, port);
            console.log(`[Gateway] Already running — detected via gatewayStatus query at ${host}:${port}`);
          }
        });

        // Listen for explicit gatewayStop messages coming from JS or native
        const stopListener = (msg) => {
          if (msg && msg.type === 'gatewayStopped') {
            try {
              if (Platform.OS === 'android' && NativeModules?.ForegroundBridge?.stopService) {
                NativeModules.ForegroundBridge.stopService();
              }
            } catch (_) {}
          }
        };
        stoppedSubRef.current = node.channel.addListener('gatewayStopped', stopListener);
      } catch (channelErr) {
        console.warn('[Gateway] Channel setup failed:', channelErr?.message || channelErr);
      }
    }

    if (!_nodeStarted) {
      try {
        // Ensure the native bridge for nodejs-mobile is present before starting.
        if (!NativeModules || !NativeModules.RNNodeJsMobile || typeof NativeModules.RNNodeJsMobile.startNodeProject !== 'function') {
          console.warn('[Gateway] native RNNodeJsMobile module not available; skipping embedded Node startup');
          return;
        }

        node.start('main.js');
        _nodeStarted = true;
        // Begin polling /api/health in the background so readiness is detected
        // even if the 'gatewayReady' channel event fires before our listener
        // is registered, or if Node.js starts slowly on a low-end device.
        startGatewayHealthPolling('127.0.0.1', 3045);
        // Start Android foreground service to keep embedded Node gateway alive
        try {
          if (Platform.OS === 'android' && NativeModules?.ForegroundBridge?.startService) {
            NativeModules.ForegroundBridge.startService();
          }
        } catch (_) {}
      } catch (startErr) {
        console.warn('[Gateway] start() threw:', startErr?.message || startErr);
        return;
      }

      // Set default gateway host if not already configured.
      try {
        const existing = await AsyncStorage.getItem(GATEWAY_HOST_KEY);
        if (!existing || !existing.trim()) {
          await AsyncStorage.setItem(GATEWAY_HOST_KEY, EMBEDDED_GATEWAY_HOST);
        }
      } catch (_) { }
    }

    // Ask gateway for its current state (triggers gatewayReady/gatewayStatus if already running).
    if (node.channel) {
      try { node.channel.send(JSON.stringify({ type: 'gatewayStatus' })); } catch (_) { }
    }
    // Inform the Node gateway whether this device is an Android TV so it can
    // tune its WebTorrent connection limits for lower-memory TV SoCs.
    if (node.channel) {
      try {
        // Also restore the torrent upload (seeding) limit chosen in Settings.
        const uploadLimitKBps = await readSavedUploadLimit();
        node.channel.send(JSON.stringify({ type: 'setDeviceConfig', isTV: Boolean(Platform.isTV), uploadLimitKBps }));
      } catch (_) { }
    }
    } catch (outerErr) {
      // Safety net: prevent any unexpected error from becoming an unhandled
      // Promise rejection (which is fatal in React Native release builds).
      console.warn('[Gateway] unexpected error in startNodeGateway:', outerErr?.message || outerErr);
    }
  };

  const fontsReady = Boolean(fontsLoaded || fontError);

  return (
    <SafeAreaProvider>
      <ErrorBoundary>
        <AppNavigator fontsReady={fontsReady} />
        {wafMounted && <WafWebViewDialog />}
        {sandboxMounted && <ProviderSandboxHost />}
      </ErrorBoundary>
    </SafeAreaProvider>
  );
}
