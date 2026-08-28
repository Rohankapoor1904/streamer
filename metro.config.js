const path = require('path');
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

// Safe minification — let Hermes handle bytecode optimization
config.transformer = {
  ...config.transformer,
  minifierConfig: {
    keep_classnames: false,
    keep_fnames: false,
    mangle: {
      // NOTE: do NOT set toplevel:true — breaks Hermes bytecode compilation
      toplevel: false,
    },
    compress: {
      drop_console: true,   // Remove console.log in production
      drop_debugger: true,
      // do NOT list pure_funcs — can break tree-shaking for Hermes
      passes: 1,
    },
  },
};

// Optimize resolver
config.resolver = {
  ...config.resolver,
  resolveRequest: (context, moduleName, platform) => {
    if (
      moduleName === 'undici' ||
      moduleName.startsWith('undici/') ||
      moduleName === 'stream' ||
      moduleName === 'node:stream'
    ) {
      return {
        filePath: path.resolve(__dirname, 'src/utils/nodeStreamMock.js'),
        type: 'sourceFile',
      };
    }
    return context.resolveRequest(context, moduleName, platform);
  },
  blockList: [
    /.*\/__tests__\/.*/,
    /.*\/\.expo\/.*/,
    /.*\/\.expo-shared\/.*/,
  ],
  // NOTE: Do NOT redirect nodejs-mobile-react-native here.
  // App.js uses try/catch around require() so it fails gracefully in Expo Go.
  // Overriding it with a mock would silently no-op node.start() on real devices,
  // preventing the embedded torrent gateway from ever starting.
};

module.exports = config;
