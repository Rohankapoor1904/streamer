let listeners = [];
let pendingRequests = [];
let idCounter = 0;

export const useWafStore = {
  getState: () => ({
    requests: pendingRequests,
    enqueue: (request) => {
      // If there is already an active dialog showing, reject additional secondary dialogs
      // to avoid modal spamming the user
      if (pendingRequests.length >= 1) {
        if (typeof request.reject === 'function') {
          request.reject(new Error('WAF_CONCURRENT_DIALOG_DROPPED'));
        }
        return -1;
      }
      const id = ++idCounter;
      let settled = false;
      const wrappedResolve = (val) => {
        if (settled) return;
        settled = true;
        if (typeof request.resolve === 'function') request.resolve(val);
      };
      const wrappedReject = (err) => {
        if (settled) return;
        settled = true;
        if (typeof request.reject === 'function') request.reject(err);
      };
      pendingRequests = [
        ...pendingRequests,
        {
          ...request,
          id,
          resolve: wrappedResolve,
          reject: wrappedReject,
        },
      ];
      listeners.forEach(fn => fn(pendingRequests));
      return id;
    },
    remove: (id) => {
      const removed = pendingRequests.filter(r => r.id === id);
      if (removed.length === 0) return;
      pendingRequests = pendingRequests.filter(r => r.id !== id);
      listeners.forEach(fn => fn(pendingRequests));
      removed.forEach(r => {
        if (typeof r.reject === 'function') r.reject(new Error('WAF_REQUEST_REMOVED'));
      });
    },
    clear: () => {
      const toClear = pendingRequests;
      pendingRequests = [];
      listeners.forEach(fn => fn(pendingRequests));
      toClear.forEach(r => {
        if (typeof r.reject === 'function') r.reject(new Error('WAF_CLEARED'));
      });
    },
  }),
  subscribe: (fn) => {
    listeners.push(fn);
    return () => {
      listeners = listeners.filter(l => l !== fn);
    };
  },
};
