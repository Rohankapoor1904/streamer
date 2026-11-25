/**
 * PlayerScreen was split into PlayerScreen.js + src/screens/player/*.js.
 * Source-text tests read the concatenation so assertions keep working no
 * matter which of these files a snippet lives in. PlayerScreen.js comes first
 * so index-based windows (indexOf + substring) behave exactly as before.
 */
const fs = require('fs');
const path = require('path');

const SCREENS_DIR = path.resolve(__dirname, '../../src/screens');

const PLAYER_SOURCE_FILES = [
  'PlayerScreen.js',
  'player/playerHelpers.js',
  'player/PlayerSubComponents.js',
  'player/playerStyles.js',
  'player/useSleepTimer.js',
  'player/usePlayerSubtitles.js',
  'player/useGatewayDeepScan.js',
];

const readPlayerSource = () =>
  PLAYER_SOURCE_FILES.map((file) => fs.readFileSync(path.join(SCREENS_DIR, file), 'utf8')).join('\n');

module.exports = { readPlayerSource, PLAYER_SOURCE_FILES };
