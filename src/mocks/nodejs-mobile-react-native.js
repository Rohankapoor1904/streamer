/**
 * No-op mock for nodejs-mobile-react-native.
 * Used when running in Expo Go, which cannot load native modules.
 * App.js already guards against missing .start() so this is safe.
 */
module.exports = {
  start: () => {},
  channel: {
    addListener: () => ({ remove: () => {} }),
    post: () => {},
  },
};
