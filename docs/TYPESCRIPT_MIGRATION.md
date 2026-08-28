# TypeScript Migration Guide

## Overview

This guide explains how to gradually migrate the ADM app from JavaScript to TypeScript. The TypeScript configuration is already set up with lenient settings to allow gradual migration without breaking existing code.

## Current Status

✅ **TypeScript configuration created** (`tsconfig.json`)
⚠️ **Codebase is JavaScript** - TypeScript is optional for gradual migration
📝 **Type checking available** - Can check JavaScript files with JSDoc comments

## Why TypeScript?

TypeScript provides:
- **Type safety**: Catch errors at compile time instead of runtime
- **Better IDE support**: Autocomplete, refactoring, navigation
- **Documentation**: Types serve as inline documentation
- **Refactoring confidence**: Rename and refactor with confidence
- **Fewer bugs**: Many runtime errors become compile-time errors

## Installation

TypeScript and type definitions are not installed by default to keep the bundle size small. To enable TypeScript:

```bash
# Install TypeScript
npm install --save-dev typescript @types/react @types/react-native

# Install additional type definitions as needed
npm install --save-dev @types/node
```

## Configuration

The `tsconfig.json` is configured with **lenient settings** to allow gradual migration:

- `strict: false` - Strict mode disabled (enable gradually)
- `noImplicitAny: false` - Allow implicit `any` types
- `noEmit: true` - TypeScript only checks types, doesn't emit files
- `allowJs: true` - Allow JavaScript files alongside TypeScript

### Enabling Strict Mode (Recommended for New Code)

For new TypeScript files, you can enable strict mode per-file:

```typescript
// @ts-check
// Enable strict mode for this file only
```

Or enable globally in `tsconfig.json` once ready:

```json
{
  "compilerOptions": {
    "strict": true,
    "noImplicitAny": true,
    "strictNullChecks": true
  }
}
```

## Migration Strategy

### Phase 1: Type Checking JavaScript (Current)

You can get type checking benefits without converting to TypeScript:

1. **Add JSDoc comments** to JavaScript files:

```javascript
/**
 * Validate streaming URL for security
 * @param {string} url - URL to validate
 * @param {Object} options - Validation options
 * @param {boolean} [options.allowPrivateIPs=false] - Allow private IPs
 * @param {boolean} [options.requireHTTPS=false] - Require HTTPS protocol
 * @returns {{ valid: boolean, error: string|null, sanitizedUrl: string|null }}
 */
export const validateStreamUrl = (url, options = {}) => {
  // ... implementation
};
```

2. **Enable type checking** in JavaScript files:

```javascript
// @ts-check
// Add this at the top of any .js file to enable type checking
```

3. **Run type checker**:

```bash
npx tsc --noEmit
```

### Phase 2: Convert Utilities First (Recommended)

Start with utility functions that have clear inputs/outputs:

1. **Rename `.js` to `.ts`**:
```bash
mv src/utils/urlValidator.js src/utils/urlValidator.ts
```

2. **Add type definitions**:

```typescript
// src/utils/urlValidator.ts

interface ValidationOptions {
  allowPrivateIPs?: boolean;
  requireHTTPS?: boolean;
}

interface ValidationResult {
  valid: boolean;
  error: string | null;
  sanitizedUrl: string | null;
}

export const validateStreamUrl = (
  url: string,
  options: ValidationOptions = {}
): ValidationResult => {
  // ... implementation
};
```

3. **Fix type errors**:
```bash
npx tsc --noEmit
```

### Phase 3: Convert Components

Convert React components to TypeScript:

1. **Rename `.js` to `.tsx`**:
```bash
mv src/components/ErrorBoundary.js src/components/ErrorBoundary.tsx
```

2. **Add prop types**:

```typescript
// src/components/ErrorBoundary.tsx
import React, { Component, ReactNode } from 'react';

interface ErrorBoundaryProps {
  children: ReactNode;
  fallback?: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
}

class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    console.error('ErrorBoundary caught error:', error, errorInfo);
  }

  render() {
    if (this.state.hasError) {
      return this.props.fallback || <Text>Something went wrong</Text>;
    }

    return this.props.children;
  }
}

export default ErrorBoundary;
```

### Phase 4: Convert Screens and Context

Convert larger files like screens and context providers:

```typescript
// src/context/DownloadContext.tsx
import React, { createContext, useContext, useState, ReactNode } from 'react';

interface Download {
  id: string;
  url: string;
  filename: string;
  progress: number;
  status: 'pending' | 'downloading' | 'paused' | 'completed' | 'error';
}

interface DownloadContextValue {
  downloads: Download[];
  addDownload: (url: string, options?: AddDownloadOptions) => Promise<void>;
  pauseDownload: (id: string) => void;
  resumeDownload: (id: string) => void;
  deleteDownload: (id: string) => void;
}

interface AddDownloadOptions {
  silentDuplicate?: boolean;
  source?: string;
}

const DownloadContext = createContext<DownloadContextValue | undefined>(undefined);

export const useDownloads = () => {
  const context = useContext(DownloadContext);
  if (!context) {
    throw new Error('useDownloads must be used within DownloadProvider');
  }
  return context;
};

interface DownloadProviderProps {
  children: ReactNode;
}

export const DownloadProvider: React.FC<DownloadProviderProps> = ({ children }) => {
  const [downloads, setDownloads] = useState<Download[]>([]);

  const addDownload = async (url: string, options: AddDownloadOptions = {}) => {
    // ... implementation
  };

  // ... other methods

  return (
    <DownloadContext.Provider value={{ downloads, addDownload, /* ... */ }}>
      {children}
    </DownloadContext.Provider>
  );
};
```

## Common Type Definitions

Create a `src/types` directory for shared types:

```typescript
// src/types/index.ts

export interface StreamSource {
  name: string;
  title: string;
  url: string;
  quality?: string;
  size?: number;
  seeds?: number;
  type: 'http' | 'torrent';
}

export interface Movie {
  id: string;
  imdb_id: string;
  title: string;
  year: number;
  poster?: string;
  background?: string;
  description?: string;
  genres?: string[];
  rating?: number;
}

export interface Episode {
  id: string;
  season: number;
  episode: number;
  title: string;
  released?: string;
  thumbnail?: string;
}

export interface DebridService {
  name: 'real-debrid' | 'alldebrid' | 'premiumize';
  apiKey: string;
  enabled: boolean;
}

export interface Settings {
  maxConcurrent: number;
  autoRetry: boolean;
  darkMode: boolean;
  debridService?: DebridService;
}
```

## Type Checking Commands

Add these scripts to `package.json`:

```json
{
  "scripts": {
    "type-check": "tsc --noEmit",
    "type-check:watch": "tsc --noEmit --watch"
  }
}
```

Run type checking:

```bash
# Check all files once
npm run type-check

# Watch mode (checks on file changes)
npm run type-check:watch
```

## IDE Setup

### VS Code

1. Install extensions:
   - **TypeScript and JavaScript Language Features** (built-in)
   - **ESLint** (for linting)
   - **Prettier** (for formatting)

2. Enable type checking in JavaScript:

Create `.vscode/settings.json`:
```json
{
  "javascript.validate.enable": true,
  "typescript.validate.enable": true,
  "javascript.suggest.autoImports": true,
  "typescript.suggest.autoImports": true,
  "editor.codeActionsOnSave": {
    "source.fixAll.eslint": true
  }
}
```

### WebStorm / IntelliJ IDEA

TypeScript support is built-in. Enable:
- Settings → Languages & Frameworks → TypeScript
- Check "Enable TypeScript Compiler"
- Set "TypeScript version" to project version

## Gradual Migration Checklist

- [ ] Install TypeScript and type definitions
- [ ] Add JSDoc comments to existing JavaScript files
- [ ] Enable `@ts-check` in critical files
- [ ] Convert utility functions to TypeScript
- [ ] Create shared type definitions in `src/types`
- [ ] Convert components to TypeScript
- [ ] Convert context providers to TypeScript
- [ ] Convert screens to TypeScript
- [ ] Enable strict mode gradually
- [ ] Add type checking to CI pipeline

## Best Practices

### 1. Start Small

Don't try to convert everything at once. Start with:
- Utility functions (pure functions with clear inputs/outputs)
- New files (write new code in TypeScript)
- Bug fixes (convert file when fixing bugs)

### 2. Use `any` Sparingly

Avoid `any` type - it defeats the purpose of TypeScript:

```typescript
// ❌ Bad
const data: any = fetchData();

// ✅ Good
interface ApiResponse {
  data: Movie[];
  total: number;
}
const data: ApiResponse = fetchData();
```

### 3. Leverage Type Inference

TypeScript can infer many types automatically:

```typescript
// ❌ Unnecessary type annotation
const count: number = 5;

// ✅ Type is inferred
const count = 5;

// ✅ Annotate when inference isn't obvious
const count: number = getCount();
```

### 4. Use Union Types

For values that can be multiple types:

```typescript
type Status = 'pending' | 'downloading' | 'completed' | 'error';

interface Download {
  id: string;
  status: Status; // Only these 4 values allowed
}
```

### 5. Make Illegal States Unrepresentable

Use types to prevent invalid states:

```typescript
// ❌ Bad - can have error without status being 'error'
interface Download {
  status: Status;
  error?: string;
}

// ✅ Good - error only exists when status is 'error'
type Download =
  | { status: 'pending' | 'downloading' | 'completed' }
  | { status: 'error'; error: string };
```

## Troubleshooting

### "Cannot find module" errors

Install type definitions:
```bash
npm install --save-dev @types/react @types/react-native
```

### "Property does not exist" on third-party libraries

Create type declarations in `src/types/declarations.d.ts`:

```typescript
declare module 'nodejs-mobile-react-native' {
  export const start: (scriptPath: string) => void;
  export const channel: {
    addListener: (event: string, callback: (msg: string) => void) => void;
    send: (msg: string) => void;
  };
}
```

### React Native specific types

For React Native components:

```typescript
import { ViewStyle, TextStyle, ImageStyle } from 'react-native';

interface Styles {
  container: ViewStyle;
  text: TextStyle;
  image: ImageStyle;
}

const styles: Styles = {
  container: { flex: 1 },
  text: { fontSize: 16 },
  image: { width: 100, height: 100 }
};
```

## Resources

- [TypeScript Handbook](https://www.typescriptlang.org/docs/handbook/intro.html)
- [React TypeScript Cheatsheet](https://react-typescript-cheatsheet.netlify.app/)
- [React Native TypeScript](https://reactnative.dev/docs/typescript)
- [Expo TypeScript](https://docs.expo.dev/guides/typescript/)

## Support

For TypeScript migration questions:
1. Check the TypeScript Handbook
2. Review React TypeScript Cheatsheet
3. Search existing issues on GitHub
4. Ask in the team chat

Remember: TypeScript migration is gradual. Don't feel pressured to convert everything at once!
