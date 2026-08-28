# Development Guide

## Overview

This guide covers how to develop new features, write tests, debug issues, and follow code style guidelines for the ADM streaming app.

## Table of Contents

- [Getting Started](#getting-started)
- [Project Structure](#project-structure)
- [Adding New Features](#adding-new-features)
- [Testing Strategy](#testing-strategy)
- [Debugging Techniques](#debugging-techniques)
- [Code Style Guidelines](#code-style-guidelines)
- [Performance Best Practices](#performance-best-practices)
- [Security Considerations](#security-considerations)

## Getting Started

### Prerequisites

- Node.js 18+ and npm/yarn
- React Native development environment set up
- Expo CLI installed globally: `npm install -g expo-cli`
- For iOS: Xcode 14+ with command line tools
- For Android: Android Studio with SDK 33+

### Initial Setup

```bash
# Clone the repository
git clone <repository-url>
cd adm

# Install dependencies
npm install

# Set up environment variables
cp .env.example .env
# Edit .env with your configuration

# Install iOS pods (iOS only)
cd ios && pod install && cd ..

# Start development server
npm start
```

### Development Workflow

1. **Create a feature branch**:
```bash
git checkout -b feature/your-feature-name
```

2. **Make changes and test**:
```bash
# Run on Android
npm run android

# Run on iOS
npm run ios

# Run tests
npm test
```

3. **Lint and type-check**:
```bash
npm run lint
npm run type-check
```

4. **Commit and push**:
```bash
git add .
git commit -m "feat: add your feature description"
git push origin feature/your-feature-name
```

## Project Structure

```
adm/
├── src/
│   ├── components/          # Reusable UI components
│   │   ├── ErrorBoundary.js # Error boundary wrapper
│   │   └── ...
│   ├── context/             # React Context providers
│   │   ├── DownloadContext.js  # Download management state
│   │   └── ...
│   ├── navigation/          # Navigation configuration
│   │   └── AppNavigator.js  # Main navigation stack
│   ├── screens/             # App screens
│   │   ├── HomeScreen.js    # Home/library screen
│   │   ├── DiscoverScreen.js # Content discovery
│   │   ├── PlayerScreen.js  # Video player
│   │   └── SettingsScreen.js # App settings
│   ├── styles/              # Theme and styles
│   │   └── theme.js         # Color palette, spacing
│   └── utils/               # Utility functions
│       ├── addons.js        # Stremio addon integration
│       ├── cinemeta.js      # Cinemeta API client
│       ├── formatters.js    # Data formatting utilities
│       ├── secureStorage.js # Encrypted storage
│       ├── torrentio.js     # Torrentio addon client
│       └── urlValidator.js  # URL validation & SSRF prevention
├── android/                 # Android native code
├── ios/                     # iOS native code
├── nodejs-assets/           # Node.js mobile runtime
│   └── nodejs-project/      # Embedded torrent gateway
├── __tests__/               # Test files
│   ├── exploration/         # Bug exploration tests
│   ├── integration/         # Integration tests
│   └── property/            # Property-based tests
├── docs/                    # Documentation
├── scripts/                 # Build and utility scripts
├── App.js                   # App entry point
├── package.json             # Dependencies and scripts
└── README.md                # Project overview
```

## Adding New Features

### 1. Plan Your Feature

Before coding:
- Define the feature requirements clearly
- Identify which components/screens need changes
- Consider security implications (especially for network features)
- Plan the testing strategy

### 2. Create Components

#### Example: Adding a New Screen

```javascript
// src/screens/MyNewScreen.js
import React, { useState, useEffect } from 'react';
import { View, Text, StyleSheet } from 'react-native';

/**
 * MyNewScreen - Description of what this screen does
 * 
 * Features:
 * - Feature 1
 * - Feature 2
 */
const MyNewScreen = () => {
  const [data, setData] = useState([]);

  useEffect(() => {
    // Load data
    loadData();
    
    // Cleanup
    return () => {
      // Clean up subscriptions, timers, etc.
    };
  }, []);

  const loadData = async () => {
    try {
      // Fetch data
    } catch (error) {
      console.error('Failed to load data:', error);
    }
  };

  return (
    <View style={styles.container}>
      <Text>My New Screen</Text>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    padding: 16,
  },
});

export default MyNewScreen;
```

#### Example: Adding a Utility Function

```javascript
// src/utils/myUtil.js

/**
 * Description of what this utility does
 * @param {string} input - Input parameter description
 * @param {Object} options - Options object
 * @param {boolean} [options.flag=false] - Optional flag
 * @returns {string} Return value description
 * @example
 * myUtilFunction('test', { flag: true }) // "result"
 */
export const myUtilFunction = (input, options = {}) => {
  const { flag = false } = options;
  
  // Implementation
  return result;
};
```

### 3. Add Navigation

Update `src/navigation/AppNavigator.js`:

```javascript
import MyNewScreen from '../screens/MyNewScreen';

// Add to stack navigator
<Stack.Screen 
  name="MyNewScreen" 
  component={MyNewScreen}
  options={{ title: 'My Feature' }}
/>
```

### 4. Update Context (if needed)

If your feature needs global state:

```javascript
// src/context/MyFeatureContext.js
import React, { createContext, useContext, useState } from 'react';

const MyFeatureContext = createContext();

export const useMyFeature = () => {
  const context = useContext(MyFeatureContext);
  if (!context) {
    throw new Error('useMyFeature must be used within MyFeatureProvider');
  }
  return context;
};

export const MyFeatureProvider = ({ children }) => {
  const [state, setState] = useState(initialState);

  const doSomething = async () => {
    // Implementation
  };

  return (
    <MyFeatureContext.Provider value={{ state, doSomething }}>
      {children}
    </MyFeatureContext.Provider>
  );
};
```

### 5. Write Tests

See [Testing Strategy](#testing-strategy) section below.

## Testing Strategy

### Test Types

The app uses multiple testing approaches:

1. **Unit Tests**: Test individual functions and components
2. **Integration Tests**: Test feature flows (e.g., search → play)
3. **Property-Based Tests**: Test properties across many inputs
4. **E2E Tests**: Test complete user journeys (future)

### Writing Unit Tests

```javascript
// src/utils/__tests__/myUtil.test.js
import { myUtilFunction } from '../myUtil';

describe('myUtilFunction', () => {
  it('should handle valid input', () => {
    const result = myUtilFunction('test');
    expect(result).toBe('expected');
  });

  it('should handle edge cases', () => {
    expect(myUtilFunction('')).toBe('default');
    expect(myUtilFunction(null)).toBe('default');
  });

  it('should respect options', () => {
    const result = myUtilFunction('test', { flag: true });
    expect(result).toBe('flagged');
  });
});
```

### Writing Component Tests

```javascript
// src/components/__tests__/MyComponent.test.js
import React from 'react';
import { render, fireEvent } from '@testing-library/react-native';
import MyComponent from '../MyComponent';

describe('MyComponent', () => {
  it('should render correctly', () => {
    const { getByText } = render(<MyComponent />);
    expect(getByText('Expected Text')).toBeTruthy();
  });

  it('should handle button press', () => {
    const onPress = jest.fn();
    const { getByText } = render(<MyComponent onPress={onPress} />);
    
    fireEvent.press(getByText('Button'));
    expect(onPress).toHaveBeenCalled();
  });
});
```

### Writing Integration Tests

```javascript
// __tests__/integration/myFeature.test.js
import { renderApp, waitFor } from '../testUtils';

describe('My Feature Integration', () => {
  it('should complete full flow', async () => {
    const { getByText, getByTestId } = renderApp();
    
    // Navigate to feature
    fireEvent.press(getByText('My Feature'));
    
    // Perform action
    fireEvent.press(getByTestId('action-button'));
    
    // Verify result
    await waitFor(() => {
      expect(getByText('Success')).toBeTruthy();
    });
  });
});
```

### Running Tests

```bash
# Run all tests
npm test

# Run tests in watch mode
npm run test:watch

# Run tests with coverage
npm run test:coverage

# Run specific test file
npm test -- myUtil.test.js
```

### Test Coverage Goals

- **Utilities**: >80% coverage
- **Components**: >70% coverage
- **Screens**: >60% coverage
- **Overall**: >70% coverage

## Debugging Techniques

### React Native Debugger

1. **Install React Native Debugger**:
```bash
# macOS
brew install --cask react-native-debugger

# Windows/Linux
# Download from https://github.com/jhen0409/react-native-debugger/releases
```

2. **Enable debugging**:
- Shake device or press Cmd+D (iOS) / Cmd+M (Android)
- Select "Debug"
- React Native Debugger will connect automatically

### Console Logging

```javascript
// Basic logging
console.log('Debug info:', data);

// Conditional logging (removed in production)
if (__DEV__) {
  console.log('Development only:', data);
}

// Error logging
console.error('Error occurred:', error);

// Warning logging
console.warn('Warning:', message);
```

### Network Debugging

Use React Native Debugger's Network tab or:

```bash
# Android
adb reverse tcp:8081 tcp:8081
adb logcat | grep -i "network"

# iOS
# Use Safari Web Inspector
# Develop → Simulator → JSContext
```

### Debugging Native Code

#### Android

```bash
# View logs
adb logcat

# Filter by tag
adb logcat -s ReactNative:V ReactNativeJS:V

# Clear logs
adb logcat -c
```

#### iOS

```bash
# View logs
xcrun simctl spawn booted log stream --level=debug

# Or use Xcode Console
# Window → Devices and Simulators → Select device → Open Console
```

### Common Issues

#### Issue: App crashes on startup

**Solution**:
1. Clear cache: `npm start -- --reset-cache`
2. Reinstall dependencies: `rm -rf node_modules && npm install`
3. Clean native builds:
   - Android: `cd android && ./gradlew clean && cd ..`
   - iOS: `cd ios && pod install && cd ..`

#### Issue: Changes not reflecting

**Solution**:
1. Reload app: Shake device → Reload
2. Restart packager: Stop and run `npm start` again
3. Clear cache: `npm start -- --reset-cache`

#### Issue: Network requests failing

**Solution**:
1. Check URL validation (might be blocking valid URLs)
2. Verify network security config (Android)
3. Check device network connectivity
4. Use React Native Debugger to inspect requests

## Code Style Guidelines

### General Principles

1. **Write clear, readable code** - Code is read more than written
2. **Use meaningful names** - Variables and functions should be self-documenting
3. **Keep functions small** - One function, one responsibility
4. **Comment complex logic** - Explain why, not what
5. **Handle errors gracefully** - Never swallow errors silently

### JavaScript/React Style

```javascript
// ✅ Good: Clear, descriptive names
const fetchUserProfile = async (userId) => {
  try {
    const response = await api.get(`/users/${userId}`);
    return response.data;
  } catch (error) {
    console.error('Failed to fetch user profile:', error);
    throw error;
  }
};

// ❌ Bad: Unclear names, no error handling
const f = async (id) => {
  const r = await api.get(`/users/${id}`);
  return r.data;
};
```

### Component Structure

```javascript
// 1. Imports
import React, { useState, useEffect } from 'react';
import { View, Text } from 'react-native';

// 2. Constants
const MAX_ITEMS = 10;

// 3. Component
const MyComponent = ({ prop1, prop2 }) => {
  // 3a. Hooks
  const [state, setState] = useState(initialValue);
  
  // 3b. Effects
  useEffect(() => {
    // Effect logic
    return () => {
      // Cleanup
    };
  }, [dependencies]);
  
  // 3c. Event handlers
  const handlePress = () => {
    // Handler logic
  };
  
  // 3d. Render
  return (
    <View>
      <Text>{prop1}</Text>
    </View>
  );
};

// 4. Styles
const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
});

// 5. Export
export default MyComponent;
```

### Naming Conventions

- **Components**: PascalCase (`MyComponent`)
- **Functions**: camelCase (`fetchData`)
- **Constants**: UPPER_SNAKE_CASE (`MAX_RETRIES`)
- **Files**: Match component name (`MyComponent.js`)
- **Test files**: `*.test.js` or `*.spec.js`

### ESLint Rules

The project uses ESLint with React Native and security plugins:

```bash
# Check for linting errors
npm run lint

# Auto-fix errors
npm run lint:fix
```

Key rules:
- No unused variables
- No console.log in production (use conditional logging)
- Proper React hooks dependencies
- Security best practices (no eval, no dangerous URLs)

## Performance Best Practices

### 1. Optimize Re-renders

```javascript
// ✅ Good: Memoize callbacks
const handlePress = useCallback(() => {
  doSomething(value);
}, [value]);

// ✅ Good: Memoize computed values
const expensiveValue = useMemo(() => {
  return computeExpensiveValue(data);
}, [data]);

// ✅ Good: Memoize components
const MemoizedComponent = React.memo(MyComponent);
```

### 2. Optimize Lists

```javascript
// ✅ Good: Use FlatList with optimization props
<FlatList
  data={items}
  renderItem={renderItem}
  keyExtractor={(item) => item.id}
  removeClippedSubviews={true}
  maxToRenderPerBatch={10}
  windowSize={5}
  initialNumToRender={10}
/>
```

### 3. Lazy Load Images

```javascript
import FastImage from 'react-native-fast-image';

// ✅ Good: Use FastImage with caching
<FastImage
  source={{ uri: imageUrl, priority: FastImage.priority.normal }}
  style={styles.image}
  resizeMode={FastImage.resizeMode.cover}
/>
```

### 4. Debounce Expensive Operations

```javascript
import { debounce } from 'lodash';

// ✅ Good: Debounce search
const debouncedSearch = useMemo(
  () => debounce((query) => performSearch(query), 300),
  []
);
```

### 5. Clean Up Resources

```javascript
useEffect(() => {
  const subscription = eventEmitter.addListener('event', handler);
  const timer = setTimeout(() => {}, 1000);
  
  // ✅ Good: Always clean up
  return () => {
    subscription.remove();
    clearTimeout(timer);
  };
}, []);
```

## Security Considerations

### 1. Validate All User Input

```javascript
// ✅ Good: Validate URLs before use
import { validateStreamUrl } from './utils/urlValidator';

const addDownload = async (url) => {
  const validation = validateStreamUrl(url);
  if (!validation.valid) {
    throw new Error(validation.error);
  }
  // Proceed with validated URL
};
```

### 2. Encrypt Sensitive Data

```javascript
// ✅ Good: Use secure storage for API keys
import { secureSetItem, secureGetItem } from './utils/secureStorage';

await secureSetItem('apiKey', userApiKey);
const apiKey = await secureGetItem('apiKey');
```

### 3. Sanitize Logs

```javascript
// ❌ Bad: Logging sensitive data
console.log('API Key:', apiKey);

// ✅ Good: Sanitize before logging
import { sanitizeUrlForLogging } from './utils/urlValidator';
console.log('URL:', sanitizeUrlForLogging(url));
```

### 4. Use HTTPS

```javascript
// ❌ Bad: HTTP for sensitive data
fetch('http://api.example.com/user');

// ✅ Good: HTTPS for all external requests
fetch('https://api.example.com/user');
```

### 5. Implement Certificate Pinning

For production, configure certificate pinning:
- See [Certificate Pinning Guide](CERTIFICATE_PINNING.md)

## Contributing

### Pull Request Process

1. Create a feature branch from `main`
2. Make your changes with tests
3. Ensure all tests pass: `npm test`
4. Lint your code: `npm run lint`
5. Type-check (if using TypeScript): `npm run type-check`
6. Update documentation if needed
7. Submit PR with clear description

### Commit Message Format

Follow conventional commits:

```
feat: add new feature
fix: fix bug in component
docs: update documentation
style: format code
refactor: refactor component
test: add tests
chore: update dependencies
```

## Resources

- [React Native Documentation](https://reactnative.dev/docs/getting-started)
- [Expo Documentation](https://docs.expo.dev/)
- [React Navigation](https://reactnavigation.org/docs/getting-started)
- [Jest Testing](https://jestjs.io/docs/getting-started)
- [React Testing Library](https://testing-library.com/docs/react-native-testing-library/intro/)

## Getting Help

- Check existing documentation in `docs/`
- Search for similar issues on GitHub
- Ask in team chat
- Review code examples in the codebase

Happy coding! 🚀
