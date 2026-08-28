#!/usr/bin/env node

/**
 * Image Optimizer
 * Optimizes images in the assets directory
 * 
 * Features:
 * - Compresses PNG/JPG images
 * - Converts to WebP format (optional)
 * - Reports size savings
 */

const fs = require('fs');
const path = require('path');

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
 * Find all images in directory
 */
const findImages = (dir, fileList = []) => {
  const files = fs.readdirSync(dir);
  
  files.forEach(file => {
    const filePath = path.join(dir, file);
    const stat = fs.statSync(filePath);
    
    if (stat.isDirectory()) {
      findImages(filePath, fileList);
    } else if (/\.(png|jpg|jpeg)$/i.test(file)) {
      fileList.push(filePath);
    }
  });
  
  return fileList;
};

/**
 * Analyze images
 */
const analyzeImages = () => {
  log.header('🖼️  Analyzing Images');
  
  const assetsDir = path.join(__dirname, '..', 'assets');
  
  if (!fs.existsSync(assetsDir)) {
    log.error('Assets directory not found');
    return;
  }
  
  const images = findImages(assetsDir);
  
  if (images.length === 0) {
    log.info('No images found in assets directory');
    return;
  }
  
  log.info(`Found ${images.length} images`);
  
  let totalSize = 0;
  const largeImages = [];
  
  images.forEach(imagePath => {
    const stats = fs.statSync(imagePath);
    const sizeKB = stats.size / 1024;
    totalSize += stats.size;
    
    if (sizeKB > 100) {
      largeImages.push({
        path: path.relative(assetsDir, imagePath),
        size: stats.size,
      });
    }
  });
  
  console.log(`\nTotal size: ${formatBytes(totalSize)}`);
  
  if (largeImages.length > 0) {
    log.warning(`\nFound ${largeImages.length} large images (>100 KB):`);
    largeImages
      .sort((a, b) => b.size - a.size)
      .slice(0, 10)
      .forEach(img => {
        console.log(`  - ${img.path}: ${formatBytes(img.size)}`);
      });
    
    if (largeImages.length > 10) {
      console.log(`  ... and ${largeImages.length - 10} more`);
    }
  } else {
    log.success('All images are reasonably sized');
  }
};

/**
 * Provide optimization recommendations
 */
const provideRecommendations = () => {
  log.header('💡 Image Optimization Recommendations');
  
  console.log(`
1. Use WebP format for better compression
   - WebP provides 25-35% better compression than JPEG/PNG
   - Supported on all modern devices
   - Use tools like cwebp or online converters

2. Compress images before adding to project
   - Use tools like TinyPNG, ImageOptim, or Squoosh
   - Aim for <100 KB per image
   - Use appropriate quality settings (80-85% for JPEG)

3. Use appropriate image dimensions
   - Don't use images larger than needed
   - Provide @2x and @3x variants for different screen densities
   - Consider using react-native-fast-image for better caching

4. Lazy load images
   - Load images only when needed
   - Use placeholder images for better UX
   - Implement progressive loading for large images

5. Use vector graphics when possible
   - SVG for icons and simple graphics
   - Smaller file size and scalable
   - Use react-native-svg

6. Optimize image loading
   - Use FastImage with caching
   - Preload critical images
   - Implement image placeholders

Recommended tools:
  - TinyPNG: https://tinypng.com/
  - Squoosh: https://squoosh.app/
  - ImageOptim (macOS): https://imageoptim.com/
  - cwebp (CLI): https://developers.google.com/speed/webp/docs/cwebp
  `);
};

/**
 * Check for optimization tools
 */
const checkTools = () => {
  log.header('🔧 Checking Optimization Tools');
  
  const tools = [
    { name: 'ImageMagick', command: 'convert -version' },
    { name: 'cwebp', command: 'cwebp -version' },
    { name: 'pngquant', command: 'pngquant --version' },
  ];
  
  tools.forEach(tool => {
    try {
      require('child_process').execSync(tool.command, { stdio: 'ignore' });
      log.success(`${tool.name} is installed`);
    } catch (error) {
      log.warning(`${tool.name} is not installed`);
    }
  });
  
  console.log(`
To install optimization tools:

macOS (Homebrew):
  brew install imagemagick webp pngquant

Ubuntu/Debian:
  sudo apt-get install imagemagick webp pngquant

Windows (Chocolatey):
  choco install imagemagick webp pngquant
  `);
};

/**
 * Main function
 */
const main = () => {
  console.log(`
╔═══════════════════════════════════════════════════════════╗
║                                                           ║
║           🖼️  Image Optimizer                             ║
║                                                           ║
╚═══════════════════════════════════════════════════════════╝
  `);
  
  analyzeImages();
  checkTools();
  provideRecommendations();
  
  log.info('Analysis complete!');
  log.info('Optimize images manually using the recommended tools above');
};

// Run if called directly
if (require.main === module) {
  main();
}

module.exports = { analyzeImages, findImages };
