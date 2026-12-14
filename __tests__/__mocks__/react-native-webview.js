const React = require('react');
const { View } = require('react-native');

const WebView = React.forwardRef((props, ref) => {
  React.useImperativeHandle(ref, () => ({
    injectJavaScript: jest.fn(),
    reload: jest.fn(),
  }));
  return React.createElement(View, { testID: 'mock-webview', ...props });
});

module.exports = {
  __esModule: true,
  WebView,
  default: WebView,
};
