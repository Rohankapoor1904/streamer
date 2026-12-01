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

const nativeBridge = (window as unknown as {ReactNativeWebView: NativeBridge})
  .ReactNativeWebView;

const send = (message: SandboxMessage): void => {
  try {
    nativeBridge.postMessage(JSON.stringify(message));
  } catch {
    // Nothing else to do: the bridge is the only channel out.
  }
};

export interface SandboxWorkerLike {
  postMessage: (_message: unknown) => void;
  terminate: () => void;
  onmessage: ((_event: {data: SandboxMessage}) => void) | null;
  onerror: ((_event: {message?: string}) => void) | null;
}

interface ActiveInvoke {
  worker: SandboxWorkerLike;
  timer: number;
}

const active = new Map<string, ActiveInvoke>();
let workerUrl = '';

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

  const instance: SandboxWorkerLike = {
    onmessage: null,
    onerror: null,
    postMessage(data: unknown) {
      if (isTerminated) return;
      if (messageHandler) {
        setTimeout(() => {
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
      instance.onmessage = null;
      instance.onerror = null;
    },
  };

  const inlineScope: Record<string, unknown> = {
    postMessage(data: unknown) {
      if (isTerminated) return;
      setTimeout(() => {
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
    setTimeout: (...args: any[]) => (setTimeout as any)(...args),
    clearTimeout: (...args: any[]) => (clearTimeout as any)(...args),
    setInterval: (...args: any[]) => (setInterval as any)(...args),
    clearInterval: (...args: any[]) => (clearInterval as any)(...args),
    Promise,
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
      `"use strict";\n${__WORKER_SOURCE__}`,
    );
    fn(inlineScope, inlineScope, undefined, undefined);
  } catch (err: any) {
    setTimeout(() => {
      instance.onerror?.({message: err?.message || String(err)});
    }, 0);
  }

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

const spawnWorker = (): SandboxWorkerLike => {
  try {
    if (typeof Worker !== 'function') {
      return createInlineWorker();
    }
    return new Worker(getWorkerUrl());
  } catch {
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
  const worker = warmPool.shift() ?? spawnWorker();
  // Refill the pool off the critical path.
  setTimeout(prewarmWorker, 0);
  return worker;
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

  let worker: SandboxWorkerLike;
  try {
    worker = takeWorker();
  } catch {
    worker = createInlineWorker();
  }

  const timer = setTimeout(() => {
    cleanup(token);
    send({type: 'result', token, error: 'Provider execution timed out'});
  }, message.timeoutMs) as unknown as number;

  active.set(token, {worker, timer});

  worker.onmessage = (event: {data: SandboxMessage}) => {
    const payload = event.data;
    if (!payload || !('type' in payload)) {
      return;
    }
    if (payload.type === 'rpc' || payload.type === 'log') {
      send(payload);
      return;
    }
    if (payload.type === 'result') {
      send(payload);
      cleanup(token);
    }
  };

  worker.onerror = event => {
    send({
      type: 'result',
      token,
      error: event.message || 'Provider execution failed',
    });
    cleanup(token);
  };

  worker.postMessage(message);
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
