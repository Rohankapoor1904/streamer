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
      pendingRequests = [...pendingRequests, { ...request, id }];
      listeners.forEach(fn => fn(pendingRequests));
      return id;
    },
    remove: (id) => {
      pendingRequests = pendingRequests.filter(r => r.id !== id);
      listeners.forEach(fn => fn(pendingRequests));
    },
    clear: () => {
      pendingRequests.forEach(r => {
        if (typeof r.reject === 'function') r.reject(new Error('WAF_CLEARED'));
      });
      pendingRequests = [];
      listeners.forEach(fn => fn(pendingRequests));
    },
  }),
  subscribe: (fn) => {
    listeners.push(fn);
    return () => {
      listeners = listeners.filter(l => l !== fn);
    };
  },
};
