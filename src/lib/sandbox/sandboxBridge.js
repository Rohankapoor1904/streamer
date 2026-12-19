import {
  MAX_MODULE_SIZE,
  SANDBOX_INVOKE_TIMEOUT_MS,
} from './protocol';
import { handleProviderRpc } from './providerRpc';

const MAX_ACTIVE_INVOKES = 16;

const randomToken = () => {
  let token = '';
  for (let i = 0; i < 4; i++) {
    token += Math.random().toString(36).slice(2, 10);
  }
  return token;
};

class SandboxBridge {
  constructor() {
    this.injector = null;
    this.ready = false;
    this.queue = [];
    this.waitQueue = [];
    this.activeTokens = new Set();
    this.pending = new Map();
    this.reloadRequester = null;
    this.readyTimer = null;
    // Reload-storm guard: the sandbox document already terminates the worker
    // behind a timed-out invoke, so a single slow provider must NOT reload the
    // whole WebView — that kills every other in-flight invoke. Only reload
    // when several invokes time out back-to-back (the signature of a wedged
    // WebView), and at most once per cooldown window.
    this.timeoutStrikes = 0;
    this.lastReloadAt = 0;
    this.lastActivityAt = 0;
    this.startFailed = false;
    this.demandHandler = null;
  }

  /** Registers a callback to lazily mount ProviderSandboxHost on demand if post() runs early. */
  setDemandHandler(handler) {
    this.demandHandler = typeof handler === 'function' ? handler : null;
  }

  /** Called by the host component once the WebView is mounted. */
  register(injector, requestReload) {
    this.injector = injector;
    this.reloadRequester = requestReload;
    this.startFailed = false;
    this.lastActivityAt = Date.now();
    this.startReadyTimer();
  }

  detachForReload() {
    this.injector = null;
    this.ready = false;
    if (this.readyTimer) {
      clearTimeout(this.readyTimer);
      this.readyTimer = null;
    }
  }

  unregister() {
    this.injector = null;
    this.ready = false;
    this.startFailed = false;
    if (this.readyTimer) {
      clearTimeout(this.readyTimer);
      this.readyTimer = null;
    }
    this.queue.length = 0;
    this.waitQueue.length = 0;
    this.activeTokens.clear();
    for (const [token, entry] of this.pending) {
      clearTimeout(entry.timer);
      entry.signal?.removeEventListener?.('abort', entry.onAbort);
      entry.reject(new Error('Provider sandbox was torn down'));
      this.pending.delete(token);
    }
  }

  post(message) {
    if (!this.injector || !this.ready) {
      if (!this.injector) {
        this.demandHandler?.();
      } else if (this.startFailed && this.reloadRequester && (Date.now() - this.lastReloadAt) > 15_000) {
        this.startFailed = false;
        this.lastReloadAt = Date.now();
        this.queue.push(message);
        this.reloadRequester();
        return;
      } else if (!this.readyTimer) {
        this.startReadyTimer();
      }
      this.queue.push(message);
      return;
    }
    // SPEED FIX: inject the frame as a JSON *string literal* (JSON.stringify of
    // the JSON text) instead of base64. The sandbox document already accepts
    // raw JSON frames. Frames carry whole provider modules and full provider
    // HTML pages; UTF-8 + base64 encoding them in JS on the host (Hermes has no
    // JIT) and base64-decoding them again in the WebView dominated provider
    // search/stream time. Safety is unchanged: JSON.stringify escapes quotes,
    // backslashes and control characters, and U+2028/U+2029 are escaped here,
    // so no provider data can break out of the injected string.
    const literal = JSON.stringify(JSON.stringify(message))
      .replace(/\u2028/g, '\\u2028')
      .replace(/\u2029/g, '\\u2029');
    this.injector(`window.__sandboxReceive(${literal});true;`);
  }

  flush() {
    if (!this.ready) {
      return;
    }
    const queued = this.queue.splice(0, this.queue.length);
    for (const message of queued) {
      this.post(message);
    }
  }

  startReadyTimer() {
    if (this.readyTimer) {
      clearTimeout(this.readyTimer);
    }
    this.readyTimer = setTimeout(() => {
      this.readyTimer = null;
      if (this.ready) {
        return;
      }
      this.startFailed = true;
      this.queue.length = 0;
      this.waitQueue.length = 0;
      this.activeTokens.clear();
      for (const token of Array.from(this.pending.keys())) {
        this.settle(token, new Error('Provider sandbox failed to start'));
      }
    }, 10_000);
  }

  pumpQueue() {
    while (this.activeTokens.size < MAX_ACTIVE_INVOKES && this.waitQueue.length > 0) {
      const nextToken = this.waitQueue.shift();
      const entry = this.pending.get(nextToken);
      if (!entry || entry.signal?.aborted) continue;
      this.activeTokens.add(nextToken);
      entry.startDispatch?.();
    }
  }

  settle(token, error, result) {
    const entry = this.pending.get(token);
    if (!entry) {
      return;
    }
    this.pending.delete(token);
    const wasActive = this.activeTokens.delete(token);
    clearTimeout(entry.timer);
    if (entry.onAbort && entry.signal) {
      entry.signal.removeEventListener('abort', entry.onAbort);
    }
    if (wasActive) {
      this.pumpQueue();
    }
    if (error) {
      entry.reject(error);
    } else {
      entry.resolve(result);
    }
  }

  /** WebView `onMessage` handler. */
  handleSandboxMessage = (raw) => {
    let message;
    try {
      message = JSON.parse(raw);
    } catch {
      return;
    }
    if (!message || typeof message !== 'object') {
      return;
    }

    switch (message.type) {
      case 'ready':
        this.ready = true;
        this.startFailed = false;
        this.timeoutStrikes = 0;
        this.lastActivityAt = Date.now();
        if (this.readyTimer) {
          clearTimeout(this.readyTimer);
          this.readyTimer = null;
        }
        this.flush();
        return;

      case 'log':
        this.lastActivityAt = Date.now();
        this.timeoutStrikes = 0;
        if (message.level === 'error') {
          if (/failed to connect|connection reset|econnreset|econnrefused|enotfound|etimedout|timeout|network request failed|not verified|certificate|ssl|abort|cancel/i.test(String(message.message || ''))) {
            console.log('[provider sandbox]', message.message);
          } else {
            console.warn('[provider sandbox]', message.message);
          }
        } else {
          console.log('[provider sandbox]', message.message);
        }
        return;

      case 'rpc': {
        this.lastActivityAt = Date.now();
        this.timeoutStrikes = 0;
        const entry = this.pending.get(message.token);
        if (!entry) {
          return;
        }
        handleProviderRpc(entry.providerValue, message.operation, message.args, entry.signal, entry.author)
          .then(result => {
            this.post({
              type: 'rpc-result',
              token: message.token,
              id: message.id,
              result,
            });
          })
          .catch(error => {
            this.post({
              type: 'rpc-result',
              token: message.token,
              id: message.id,
              error: error instanceof Error ? error.message : String(error),
            });
          });
        return;
      }

      case 'result':
        this.lastActivityAt = Date.now();
        this.timeoutStrikes = 0;
        if (message.error) {
          this.settle(message.token, new Error(message.error));
        } else {
          const entry = this.pending.get(message.token);
          if (entry && message.state) {
            onStateSaved?.(entry.providerValue, message.state);
          }
          // A successful invoke is proof the WebView is healthy — reset the
          // timeout strike counter so one slow provider never trips a reload.
          this.settle(message.token, null, message.result);
        }
        return;
    }
  };

  invoke(params) {
    const { moduleCode, providerValue, exportName, args, state, signal, author = 'default' } = params;

    if (!moduleCode || moduleCode.length > MAX_MODULE_SIZE) {
      return Promise.reject(new Error('Provider module is missing or too large'));
    }
    if (signal?.aborted) {
      return Promise.reject(new Error('Provider request aborted'));
    }

    if (
      this.injector &&
      !this.ready &&
      this.startFailed &&
      this.reloadRequester &&
      (Date.now() - this.lastReloadAt) > 15_000
    ) {
      this.startFailed = false;
      this.lastReloadAt = Date.now();
      this.reloadRequester();
    }

    const token = randomToken();

    return new Promise((resolve, reject) => {
      let started = false;
      const entry = {
        providerValue,
        author,
        resolve,
        reject,
        timer: null,
        onAbort: null,
        signal,
        startDispatch: () => {
          if (started || !this.pending.has(token)) return;
          started = true;
          entry.timer = setTimeout(() => {
            this.post({ type: 'cancel', token });
            this.settle(token, new Error(`Provider ${providerValue} timed out`));
            this.timeoutStrikes += 1;
            const now = Date.now();
            const isWebViewWedged = this.lastActivityAt > 0 && (now - this.lastActivityAt) > 25_000;
            if (this.timeoutStrikes >= 5 && isWebViewWedged && now - this.lastReloadAt > 120_000) {
              this.timeoutStrikes = 0;
              this.lastReloadAt = now;
              this.reloadRequester?.();
            }
          }, SANDBOX_INVOKE_TIMEOUT_MS + 2_000);

          this.post({
            type: 'invoke',
            token,
            moduleCode,
            exportName,
            args,
            state: state || {},
            timeoutMs: SANDBOX_INVOKE_TIMEOUT_MS,
          });
        },
      };

      entry.onAbort = () => {
        if (started) {
          this.post({ type: 'cancel', token });
        }
        this.settle(token, new Error('Provider request aborted'));
      };
      signal?.addEventListener('abort', entry.onAbort, { once: true });

      this.pending.set(token, entry);

      if (this.activeTokens.size < MAX_ACTIVE_INVOKES) {
        this.activeTokens.add(token);
        entry.startDispatch();
      } else {
        this.waitQueue.push(token);
      }
    });
  }

  /** Called by the host component when the WebView reloads. */
  handleReload() {
    this.ready = false;
    this.startFailed = false;
    this.queue.length = 0;
    this.waitQueue.length = 0;
    this.activeTokens.clear();
    for (const token of Array.from(this.pending.keys())) {
      this.settle(token, new Error('Provider sandbox reloaded'));
    }
    this.startReadyTimer();
  }
}

let onStateSaved = null;

/** ProviderManager registers here so provider state survives across invokes. */
export const setSandboxStateHandler = (handler) => {
  onStateSaved = handler;
};

export const sandboxBridge = new SandboxBridge();
