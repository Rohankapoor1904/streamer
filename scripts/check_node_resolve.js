try {
  console.log(require.resolve('react-native/package.json'));
  console.log(require.resolve('expo/package.json'));
} catch (e) {
  console.error('RESOLVE_ERROR', e && e.message);
  process.exit(2);
}
