export const DEFAULT_RATE_LIMIT = {
  requestsPerSecond: 20,
  burst: 30,
  maxConcurrentPerHost: 12,
  maxConcurrentTotal: 48,
  maxQueueWaitMs: 25_000,
  maxQueuedPerHost: 64,
};

export class DomainRateLimiter {
  constructor(options = {}) {
    this.options = {...DEFAULT_RATE_LIMIT, ...options};
    this.hosts = new Map();
    this.totalActive = 0;
    this.pumpScheduled = false;
  }

  getBucketKey(host) {
    const normalized = (host || '').toLowerCase();
    const parts = normalized.split('.');
    if (parts.length >= 2) {
      return parts.slice(-2).join('.');
    }
    return normalized;
  }

  getHost(host) {
    let state = this.hosts.get(host);
    if (!state) {
      state = {
        tokens: this.options.burst,
        lastRefillAt: Date.now(),
        active: 0,
        queue: [],
      };
      this.hosts.set(host, state);
    }
    return state;
  }

  refill(state, now) {
    const elapsed = now - state.lastRefillAt;
    if (elapsed <= 0) {
      return;
    }
    const gained = (elapsed / 1000) * this.options.requestsPerSecond;
    if (gained <= 0) {
      return;
    }
    state.tokens = Math.min(this.options.burst, state.tokens + gained);
    state.lastRefillAt = now;
  }

  canStart(state) {
    return (
      state.tokens >= 1 &&
      state.active < this.options.maxConcurrentPerHost &&
      this.totalActive < this.options.maxConcurrentTotal
    );
  }

  pump() {
    let progressed = false;
    for (const state of this.hosts.values()) {
      const now = Date.now();
      this.refill(state, now);
      while (state.queue.length > 0 && this.canStart(state)) {
        const release = state.queue.shift();
        if (release) {
          state.tokens = Math.max(0, state.tokens - 1);
          state.active += 1;
          this.totalActive += 1;
          release();
          progressed = true;
        }
      }
    }
    this.schedulePump(progressed);
  }

  schedulePump(force = false) {
    if (this.pumpScheduled) {
      return;
    }
    const hasWaiters = Array.from(this.hosts.values()).some(
      state => state.queue.length > 0,
    );
    if (!hasWaiters && !force) {
      return;
    }
    if (!hasWaiters) {
      return;
    }
    this.pumpScheduled = true;
    const delay = Math.max(
      50,
      Math.ceil(1000 / this.options.requestsPerSecond),
    );
    setTimeout(() => {
      this.pumpScheduled = false;
      this.pump();
    }, delay);
  }

  async acquire(host, signal = null) {
    if (signal?.aborted) {
      throw new Error('Rate limit wait aborted');
    }
    const key = this.getBucketKey(host);
    const state = this.getHost(key);
    this.refill(state, Date.now());
    let reservedByPump = false;

    if (!this.canStart(state)) {
      if (state.queue.length >= this.options.maxQueuedPerHost) {
        throw new Error(`Too many pending requests for ${key}`);
      }
      await new Promise((resolve, reject) => {
        let settled = false;
        let onAbort = null;

        const cleanup = () => {
          if (onAbort && signal) {
            signal.removeEventListener('abort', onAbort);
          }
          const index = state.queue.indexOf(release);
          if (index >= 0) {
            state.queue.splice(index, 1);
          }
        };

        const timer = setTimeout(() => {
          if (settled) return;
          settled = true;
          cleanup();
          reject(new Error(`Rate limit wait exceeded for ${key}`));
        }, this.options.maxQueueWaitMs);

        if (signal) {
          onAbort = () => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            cleanup();
            reject(new Error('Rate limit wait aborted'));
          };
          signal.addEventListener('abort', onAbort, { once: true });
        }

        function release() {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          if (onAbort && signal) {
            signal.removeEventListener('abort', onAbort);
          }
          resolve();
        }

        state.queue.push(release);
        this.schedulePump(true);
      });
      reservedByPump = true;
    }

    if (!reservedByPump) {
      state.tokens = Math.max(0, state.tokens - 1);
      state.active += 1;
      this.totalActive += 1;
    }

    let released = false;
    return () => {
      if (released) {
        return;
      }
      released = true;
      state.active = Math.max(0, state.active - 1);
      this.totalActive = Math.max(0, this.totalActive - 1);
      this.schedulePump(true);
    };
  }

  reset() {
    this.hosts.clear();
    this.totalActive = 0;
  }
}

export const providerRateLimiter = new DomainRateLimiter();
