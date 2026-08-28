#!/usr/bin/env node

/**
 * Bundle Size Analyzer
 * Analyzes JavaScript bundle size and reports on large dependencies
 */

const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

// Performance budgets (in KB)
const BUDGETS = {
  total: 5000,        // 5 MB total bundle
  vendor: 3000,       // 3 MB for dependencies
  app: 2000,          // 2 MB for app code
  singleFile: 500,    // 500 KB for any single file
};

// ANSI color codes
const colors = {
  reset: '\x1b[0m',
  red: '\x1b[31m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  blue: '\x1b[34m',
  cyan: '\x1b[36m',
};

const log = {
  info: (msg) => console.log(`${colors.blue}ℹ${colors.reset} ${msg}`),
  success: (msg) => console.log(`${colors.green}✓${colors.reset} ${msg}`),
  warning: (msg) => console.log(`${colors.yellow}⚠${colors.reset} ${msg}`),
  error: (msg) => console.log(`${colors.red}✗${colors.reset} ${msg}`),
  header: (msg) => console.log(`\n${colors.cyan}${msg}${colors.reset}`),
};

/**
 * Format bytes to human-readable string
 */
const formatBytes = (bytes) => {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
};

/**
 * Get file size
 */
const getFileSize = (filePath) => {
  try {
    const stats = fs.statSync(filePath);
    return stats.size;
  } catch (error) {
    return 0;
  }
};

/**
 * Analyze package.json dependencies
 */
const analyzeDependencies = () => {
  log.header('📦 Analyzing Dependencies');
  
  const packageJsonPath = path.join(__dirname, '..', 'package.json');
  const packageJson = JSON.parse(fs.readFileSync(packageJsonPath, 'utf8'));
  
  const deps = packageJson.dependencies || {};
  const devDeps = packageJson.devDependencies || {};
  
  log.info(`Production dependencies: ${Object.keys(deps).length}`);
  log.info(`Development dependencies: ${Object.keys(devDeps).length}`);
  
  // Check for large dependencies
  const largeDeps = [
    'react-native',
    'expo',
    'webtorrent',
    '@react-navigation/native',
  ];
  
  console.log('\nLarge dependencies:');
  largeDeps.forEach(dep => {
    if (deps[dep]) {
      console.log(`  - ${dep}: ${deps[dep]}`);
    }
  });
};

/**
 * Analyze bundle files
 */
const analyzeBundleFiles = () => {
  log.header('📊 Analyzing Bundle Files');
  
  // Check for common bundle locations
  const bundlePaths = [
    'android/app/build/generated/assets/react/release/index.android.bundle',
    'ios/build/Build/Products/Release-iphonesimulator/main.jsbundle',
    '.expo/web/cache/production/bundle.js',
  ];
  
  let foundBundle = false;
  
  for (const bundlePath of bundlePaths) {
    const fullPath = path.join(__dirname, '..', bundlePath);
    const size = getFileSize(fullPath);
    
    if (size > 0) {
      foundBundle = true;
      const sizeKB = size / 1024;
      const status = sizeKB > BUDGETS.total ? 'error' : sizeKB > BUDGETS.total * 0.8 ? 'warning' : 'success';
      
      log[status](`${bundlePath}: ${formatBytes(size)}`);
      
      if (sizeKB > BUDGETS.total) {
        log.error(`  Bundle exceeds budget of ${BUDGETS.total} KB`);
      } else if (sizeKB > BUDGETS.total * 0.8) {
        log.warning(`  Bundle is approaching budget limit (${Math.round(sizeKB / BUDGETS.total * 100)}%)`);
      }
    }
  }
  
  if (!foundBundle) {
    log.warning('No bundle files found. Build the app first:');
    console.log('  - Android: npm run build:android:local');
    console.log('  - iOS: npm run build:ios:local');
  }
};

/**
 * Check for duplicate dependencies
 */
const checkDuplicates = () => {
  log.header('🔍 Checking for Duplicate Dependencies');
  
  try {
    const output = execSync('npm ls --all --json', { encoding: 'utf8', stdio: ['pipe', 'pipe', 'ignore'] });
    const tree = JSON.parse(output);
    
    const allDeps = new Map();
    
    const traverse = (node, depth = 0) => {
      if (!node.dependencies) return;
      
      for (const [name, info] of Object.entries(node.dependencies)) {
        const version = info.version;
        if (!allDeps.has(name)) {
          allDeps.set(name, new Set());
        }
        allDeps.get(name).add(version);
        
        traverse(info, depth + 1);
      }
    };
    
    traverse(tree);
    
    const duplicates = Array.from(allDeps.entries())
      .filter(([name, versions]) => versions.size > 1)
      .sort((a, b) => b[1].size - a[1].size);
    
    if (duplicates.length === 0) {
      log.success('No duplicate dependencies found');
    } else {
      log.warning(`Found ${duplicates.length} dependencies with multiple versions:`);
      duplicates.slice(0, 10).forEach(([name, versions]) => {
        console.log(`  - ${name}: ${Array.from(versions).join(', ')}`);
      });
      
      if (duplicates.length > 10) {
        console.log(`  ... and ${duplicates.length - 10} more`);
      }
      
      console.log('\nConsider using npm dedupe or yarn dedupe to reduce duplicates');
    }
  } catch (error) {
    log.warning('Could not analyze dependency tree');
  }
};

/**
 * Provide optimization recommendations
 */
const provideRecommendations = () => {
  log.header('💡 Optimization Recommendations');
  
  console.log(`
1. Enable Hermes Engine (if not already enabled)
   - Smaller bundle size
   - Faster startup time
   - Lower memory usage

2. Use ProGuard/R8 for Android
   - Already configured in android/app/proguard-rules.pro
   - Shrinks and obfuscates code

3. Enable code splitting (if using web)
   - Split large dependencies into separate chunks
   - Lazy load non-critical features

4. Optimize images
   - Use WebP format for images
   - Compress images before bundling
   - Run: npm run optimize:images

5. Remove unused dependencies
   - Review package.json for unused packages
   - Use npm-check or depcheck tools

6. Use production builds
   - Always test with production builds
   - Development builds are much larger

7. Analyze bundle composition
   - Run: npm run analyze:bundle
   - Identify large dependencies
   - Consider alternatives for large packages

8. Enable minification
   - Ensure minification is enabled in release builds
   - Check metro.config.js settings
  `);
};

/**
 * Main function
 */
const main = () => {
  console.log(`
╔═══════════════════════════════════════════════════════════╗
║                                                           ║
║           📦 Bundle Size Analyzer                         ║
║                                                           ║
╚═══════════════════════════════════════════════════════════╝
  `);
  
  analyzeDependencies();
  analyzeBundleFiles();
  checkDuplicates();
  provideRecommendations();
  
  log.header('📈 Performance Budgets');
  console.log(`
  Total bundle:     ${BUDGETS.total} KB
  Vendor code:      ${BUDGETS.vendor} KB
  App code:         ${BUDGETS.app} KB
  Single file:      ${BUDGETS.singleFile} KB
  `);
  
  log.info('Analysis complete!');
};

// Run if called directly
if (require.main === module) {
  main();
}

module.exports = { analyzeDependencies, analyzeBundleFiles, checkDuplicates };
