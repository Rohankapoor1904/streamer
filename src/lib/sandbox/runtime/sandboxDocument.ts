/**
 * Sandbox document: the WebView page that hosts provider workers.
 *
 * It holds no provider code itself. Its only jobs are:
 *  - spawn one nested Worker per invoke (fresh realm, no shared prototypes)
 *  - relay RPC frames between the worker and the native host
 *  - terminate a worker that overruns its timeout, which is the only way to
 *    stop a runaway `while (true) {}`
 *
 * The worker bundle is inlined at build time as `__WORKER_SOURCE__`.
 */
import type {HostMessage, SandboxMessage} from '../protocol';
import {base64ToBytes} from '../base64';

declare const __WORKER_SOURCE__: string;

interface NativeBridge {
  postMessage: (_message: string) => void;
}

const nativeBridge = (window as unknown as {ReactNativeWebView?: NativeBridge})
  .ReactNativeWebView;
const nativePostMessage = nativeBridge?.postMessage?.bind(nativeBridge);

// Hide the native bridge from global window scope so inline-worker fallback
// code cannot access window.ReactNativeWebView directly to forge frames.
try {
  Object.defineProperty(window, 'ReactNativeWebView', {
    value: undefined,
    writable: false,
    configurable: false,
  });
} catch {
  // Ignore if host WebView marks ReactNativeWebView non-configurable.
}

const send = (message: SandboxMessage): void => {
  try {
    nativePostMessage?.(JSON.stringify(message));
  } catch {
    // Nothing else to do: the bridge is the only channel out.
  }
};

export interface SandboxWorkerLike {
  postMessage: (_message: unknown) => void;
  terminate: () => void;
  onmessage: ((_event: {data: SandboxMessage}) => void) | null;
  onerror: ((_event: {message?: string}) => void) | null;
  __sandboxDead?: boolean;
  __sandboxInline?: boolean;
}

interface ActiveInvoke {
  worker: SandboxWorkerLike;
  timer: number;
}

const active = new Map<string, ActiveInvoke>();
let workerUrl = '';
let blobWorkersBroken = false;

const getWorkerUrl = (): string => {
  if (!workerUrl) {
    const blob = new Blob([__WORKER_SOURCE__], {
      type: 'application/javascript',
    });
    workerUrl = URL.createObjectURL(blob);
  }
  return workerUrl;
};

/**
 * Creates an in-realm worker fallback when native WebWorker is restricted,
 * unavailable, or blocked by Android WebView origin/CSP policies (e.g. on
 * Android TV boxes and older Chromium engines).
 */
const createInlineWorker = (): SandboxWorkerLike => {
  let messageHandler: ((_event: {data: any}) => void) | null = null;
  let isTerminated = false;
  const pendingTimers = new Set<number>();
  const pendingIntervals = new Set<number>();

  const trackedSetTimeout = (...args: any[]): number => {
    if (isTerminated) return 0;
    const [fn, delay, ...rest] = args;
    const id = setTimeout(() => {
      pendingTimers.delete(id as unknown as number);
      if (!isTerminated && typeof fn === 'function') {
        fn(...rest);
      }
    }, delay) as unknown as number;
    pendingTimers.add(id);
    return id;
  };

  const trackedClearTimeout = (id: number) => {
    pendingTimers.delete(id);
    clearTimeout(id);
  };

  const trackedSetInterval = (...args: any[]): number => {
    if (isTerminated) return 0;
    const [fn, delay, ...rest] = args;
    const id = setInterval(() => {
      if (isTerminated) {
        pendingIntervals.delete(id as unknown as number);
        clearInterval(id);
        return;
      }
      if (typeof fn === 'function') {
        fn(...rest);
      }
    }, delay) as unknown as number;
    pendingIntervals.add(id);
    return id;
  };

  const trackedClearInterval = (id: number) => {
    pendingIntervals.delete(id);
    clearInterval(id);
  };

  const instance: SandboxWorkerLike = {
    onmessage: null,
    onerror: null,
    postMessage(data: unknown) {
      if (isTerminated) return;
      if (messageHandler) {
        trackedSetTimeout(() => {
          if (isTerminated) return;
          try {
            messageHandler!({data});
          } catch (err: any) {
            instance.onerror?.({message: err?.message || String(err)});
          }
        }, 0);
      }
    },
    terminate() {
      isTerminated = true;
      messageHandler = null;
      instance.onmessage = null;
      instance.onerror = null;
      pendingTimers.forEach((id) => clearTimeout(id));
      pendingTimers.clear();
      pendingIntervals.forEach((id) => clearInterval(id));
      pendingIntervals.clear();
    },
  };

  const inlineScope: Record<string, unknown> = {
    postMessage(data: unknown) {
      if (isTerminated) return;
      trackedSetTimeout(() => {
        if (isTerminated) return;
        instance.onmessage?.({data: data as SandboxMessage});
      }, 0);
    },
    addEventListener(type: string, listener: (_event: any) => void) {
      if (type === 'message') {
        messageHandler = listener;
      }
    },
    removeEventListener(type: string, listener: (_event: any) => void) {
      if (type === 'message' && messageHandler === listener) {
        messageHandler = null;
      }
    },
    Response: typeof Response !== 'undefined' ? Response : undefined,
    Headers: typeof Headers !== 'undefined' ? Headers : undefined,
    Uint8Array,
    ArrayBuffer,
    TextDecoder: typeof TextDecoder !== 'undefined' ? TextDecoder : undefined,
    TextEncoder: typeof TextEncoder !== 'undefined' ? TextEncoder : undefined,
    atob: typeof atob === 'function' ? atob : undefined,
    btoa: typeof btoa === 'function' ? btoa : undefined,
    setTimeout: trackedSetTimeout,
    clearTimeout: trackedClearTimeout,
    setInterval: trackedSetInterval,
    clearInterval: trackedClearInterval,
    Promise,
    AbortController:
      typeof AbortController !== 'undefined' ? AbortController : undefined,
    console,
    URL,
    URLSearchParams,
    Math,
    JSON,
    Date,
    RegExp,
    String,
    Number,
    Boolean,
    Array,
    Object,
  };

  try {
    // eslint-disable-next-line no-new-func
    const fn = new Function(
      'globalThis',
      'self',
      'window',
      'document',
      'ReactNativeWebView',
      'top',
      'parent',
      'frames',
      'opener',
      'location',
      'fetch',
      'XMLHttpRequest',
      'WebSocket',
      'localStorage',
      'sessionStorage',
      'indexedDB',
      `"use strict";\n${__WORKER_SOURCE__}`,
    );
    fn(inlineScope, inlineScope, undefined, undefined);
  } catch (err: any) {
    trackedSetTimeout(() => {
      instance.onerror?.({message: err?.message || String(err)});
    }, 0);
  }

    instance.__sandboxInline = true;
    return instance;
};

/**
 * A small pool of idle workers kept ready so the bundle parse/compile cost
 * happens before an invoke instead of on the user's critical path. A single
 * warm worker only covered the first of the many invokes a provider search
 * fires at once; every other one paid a cold start. Each invoke still gets a
 * fresh, never-reused worker (no shared realm between invokes).
 */
const WARM_POOL_SIZE = 3;
const warmPool: SandboxWorkerLike[] = [];

const drainWarmPool = (): void => {
  while (warmPool.length > 0) {
    const stale = warmPool.shift();
    if (stale) {
      stale.__sandboxDead = true;
      try {
        stale.terminate();
      } catch {
        // already gone
      }
    }
  }
};

const spawnWorker = (): SandboxWorkerLike => {
  try {
    if (blobWorkersBroken || typeof Worker !== 'function') {
      return createInlineWorker();
    }
    const worker = new Worker(getWorkerUrl()) as SandboxWorkerLike;
    worker.__sandboxInline = false;
    worker.__sandboxDead = false;
    worker.onerror = () => {
      worker.__sandboxDead = true;
    };
    return worker;
  } catch {
    blobWorkersBroken = true;
    return createInlineWorker();
  }
};

const prewarmWorker = (): void => {
  try {
    while (warmPool.length < WARM_POOL_SIZE) {
      warmPool.push(spawnWorker());
    }
  } catch {
    // keep whatever we managed to warm
  }
};

const takeWorker = (): SandboxWorkerLike => {
  let worker: SandboxWorkerLike | undefined;
  while (warmPool.length > 0) {
    const candidate = warmPool.shift();
    if (candidate && !candidate.__sandboxDead) {
      worker = candidate;
      break;
    }
    if (candidate) {
      try {
        candidate.terminate();
      } catch {
        // ignore dead worker termination failures
      }
    }
  }
  const resolved = worker ?? spawnWorker();
  // Refill the pool off the critical path.
  setTimeout(prewarmWorker, 0);
  return resolved;
};

const cleanup = (token: string): void => {
  const entry = active.get(token);
  if (!entry) {
    return;
  }
  active.delete(token);
  clearTimeout(entry.timer);
  try {
    entry.worker.terminate();
  } catch {
    // already gone
  }
};

const handleInvoke = (
  message: Extract<HostMessage, {type: 'invoke'}>,
): void => {
  const {token} = message;
  if (active.has(token)) {
    return;
  }

  const runWithWorker = (forceInline: boolean): void => {
    let worker: SandboxWorkerLike;
    try {
      worker = forceInline ? createInlineWorker() : takeWorker();
    } catch {
      worker = createInlineWorker();
    }

    const timer = setTimeout(() => {
      cleanup(token);
      send({type: 'result', token, error: 'Provider execution timed out'});
    }, message.timeoutMs) as unknown as number;

    let workerAlive = false;
    active.set(token, {worker, timer});

    worker.onmessage = (event: {data: SandboxMessage}) => {
      const payload = event.data;
      if (!payload || !('type' in payload) || !active.has(token)) {
        return;
      }
      workerAlive = true;
      const scopedPayload = {...payload, token} as SandboxMessage;
      if (scopedPayload.type === 'rpc' || scopedPayload.type === 'log') {
        send(scopedPayload);
        return;
      }
      if (scopedPayload.type === 'result') {
        send(scopedPayload);
        cleanup(token);
      }
    };

    worker.onerror = event => {
      if (!active.has(token)) {
        return;
      }
      if (!workerAlive && !worker.__sandboxInline && !forceInline) {
        blobWorkersBroken = true;
        drainWarmPool();
        cleanup(token);
        runWithWorker(true);
        return;
      }
      send({
        type: 'result',
        token,
        error: event.message || 'Provider execution failed',
      });
      cleanup(token);
    };

    worker.postMessage(message);
  };

  runWithWorker(false);
};

const handleHostMessage = (message: HostMessage): void => {
  if (!message || typeof message !== 'object') {
    return;
  }
  if (message.type === 'invoke') {
    handleInvoke(message);
    return;
  }
  if (message.type === 'cancel') {
    cleanup(message.token);
    return;
  }
  if (message.type === 'rpc-result') {
    const entry = active.get(message.token);
    if (entry) {
      entry.worker.postMessage(message);
    }
  }
};

const decodePayload = (raw: string): string => {
  const trimmed = raw ? raw.trim() : '';
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    return trimmed;
  }
  try {
    const bytes = base64ToBytes(trimmed);
    if (typeof TextDecoder !== 'undefined') {
      return new TextDecoder('utf-8').decode(bytes);
    }
    let s = '';
    for (let i = 0; i < bytes.length; i++) {
      s += String.fromCharCode(bytes[i]);
    }
    return decodeURIComponent(escape(s));
  } catch {
    return trimmed;
  }
};

/**
 * Native entry point. Frames arrive as either base64-encoded strings or
 * JSON-quoted string literals.
 */
(window as unknown as Record<string, unknown>).__sandboxReceive = (
  encoded: string,
) => {
  try {
    const decoded = decodePayload(encoded);
    handleHostMessage(JSON.parse(decoded) as HostMessage);
  } catch (error) {
    send({
      type: 'log',
      level: 'error',
      message: `Malformed host frame: ${
        error instanceof Error ? error.message : String(error)
      }`,
    });
  }
};

// Warm the first worker up front so even the initial invoke skips the cold
// parse/compile of the worker bundle.
prewarmWorker();

send({type: 'ready'});
