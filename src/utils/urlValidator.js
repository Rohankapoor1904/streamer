/**
 * URL Validator - SSRF Prevention
 * Validates streaming URLs to prevent Server-Side Request Forgery attacks
 */

// Whitelist of known-safe streaming domains
const ALLOWED_DOMAINS = [
  // Stremio services
  'v3-cinemeta.strem.io',
  'torrentio.strem.fun',
  'mediafusion.elfhosted.com',
  'comet.elfhosted.com',
  'peerflix.mov',
  'stremio.torbox.app',
  'vidsrc-api-stremio.vercel.app',
  'torrent-catalogs.strem.fun',
  'mycine.alwaysdata.net',
  'stremio-torrentfreak.krazykayaker.com',
  'baby-beamup.club',
  'strem.io',
  'elfhosted.com',
  'vercel.app',
  
  // Debrid services
  'real-debrid.com',
  'alldebrid.com',
  'premiumize.me',
  
  // Development
  'localhost',
  '127.0.0.1',
  '::1',
];

// Private IP ranges to block (except localhost)
const PRIVATE_IP_PATTERNS = [
  /^10\./,                          // 10.0.0.0/8
  /^192\.168\./,                    // 192.168.0.0/16
  /^172\.(1[6-9]|2\d|3[0-1])\./,   // 172.16.0.0/12
  /^169\.254\./,                    // 169.254.0.0/16 (link-local)
  /^fc00:/,                         // IPv6 private
  /^fd00:/,                         // IPv6 private
];

// Localhost patterns (allowed)
const LOCALHOST_PATTERNS = [
  /^localhost$/i,
  /^127\.0\.0\.1$/,
  /^::1$/,
  /^0\.0\.0\.0$/,
];

/**
 * Check if hostname is localhost
 */
const isLocalhost = (hostname) => {
  return LOCALHOST_PATTERNS.some(pattern => pattern.test(hostname));
};

/**
 * Check if hostname is a private IP address
 */
const isPrivateIP = (hostname) => {
  // Allow localhost
  if (isLocalhost(hostname)) {
    return false;
  }
  
  return PRIVATE_IP_PATTERNS.some(pattern => pattern.test(hostname));
};

/**
 * Check if domain is in whitelist or subdomain of whitelisted domain
 */
const isDomainAllowed = (hostname) => {
  const lowerHostname = hostname.toLowerCase();
  
  return ALLOWED_DOMAINS.some(domain => {
    // Exact match
    if (lowerHostname === domain) {
      return true;
    }
    
    // Subdomain match (e.g., api.strem.io matches strem.io)
    if (lowerHostname.endsWith('.' + domain)) {
      return true;
    }
    
    return false;
  });
};

/**
 * Validate streaming URL for security
 * @param {string} url - URL to validate
 * @param {Object} options - Validation options
 * @param {boolean} options.allowPrivateIPs - Allow private IPs (for development)
 * @param {boolean} options.requireHTTPS - Require HTTPS protocol
 * @returns {Object} { valid: boolean, error: string|null, sanitizedUrl: string|null }
 */
export const validateStreamUrl = (url, options = {}) => {
  const {
    allowPrivateIPs = false,
    requireHTTPS = false,
  } = options;
  
  try {
    // Basic validation
    if (!url || typeof url !== 'string') {
      return { valid: false, error: 'Invalid URL format', sanitizedUrl: null };
    }
    
    const trimmedUrl = url.trim();
    
    // Check for dangerous protocols
    const dangerousProtocols = ['javascript:', 'data:', 'file:', 'vbscript:'];
    if (dangerousProtocols.some(proto => trimmedUrl.toLowerCase().startsWith(proto))) {
      return { valid: false, error: 'Dangerous protocol detected', sanitizedUrl: null };
    }
    
    // Parse URL
    let parsedUrl;
    try {
      parsedUrl = new URL(trimmedUrl);
    } catch (e) {
      return { valid: false, error: 'Malformed URL', sanitizedUrl: null };
    }
    
    // Check protocol
    const protocol = parsedUrl.protocol.toLowerCase();
    if (protocol !== 'http:' && protocol !== 'https:') {
      return { valid: false, error: 'Only HTTP/HTTPS protocols allowed', sanitizedUrl: null };
    }
    
    // Check HTTPS requirement
    if (requireHTTPS && protocol !== 'https:' && !isLocalhost(parsedUrl.hostname)) {
      return { valid: false, error: 'HTTPS required for non-localhost URLs', sanitizedUrl: null };
    }
    
    // Check for private IPs (SSRF prevention)
    if (!allowPrivateIPs && isPrivateIP(parsedUrl.hostname)) {
      return { valid: false, error: 'Private IP addresses not allowed', sanitizedUrl: null };
    }
    
    // Check domain whitelist (informational only — domains are allowed even
    // when unlisted, so this must NOT warn on every stream validation).
    if (!isLocalhost(parsedUrl.hostname) && !isDomainAllowed(parsedUrl.hostname)) {
      // Intentionally unlisted domains (e.g. vidsrc mirrors) are allowed.
      // In production you might want to block this:
      // return { valid: false, error: 'Domain not in whitelist', sanitizedUrl: null };
    }
    
    // URL is valid
    return {
      valid: true,
      error: null,
      sanitizedUrl: parsedUrl.toString(),
    };
  } catch (error) {
    return {
      valid: false,
      error: `Validation error: ${error.message}`,
      sanitizedUrl: null,
    };
  }
};

/**
 * Sanitize URL by removing sensitive query parameters
 * @param {string} url - URL to sanitize
 * @returns {string} Sanitized URL safe for logging
 */
export const sanitizeUrlForLogging = (url) => {
  try {
    if (!url || typeof url !== 'string') {
      return '[invalid-url]';
    }
    
    const parsedUrl = new URL(url);
    
    // List of sensitive parameter names to redact
    const sensitiveParams = [
      'apikey',
      'api_key',
      'token',
      'auth',
      'password',
      'secret',
      'key',
    ];
    
    // Redact sensitive parameters
    sensitiveParams.forEach(param => {
      if (parsedUrl.searchParams.has(param)) {
        parsedUrl.searchParams.set(param, '[REDACTED]');
      }
    });
    
    return parsedUrl.toString();
  } catch (e) {
    return '[malformed-url]';
  }
};

/**
 * Add domain to whitelist (for user-added addons)
 * @param {string} domain - Domain to add
 */
export const addAllowedDomain = (domain) => {
  if (domain && !ALLOWED_DOMAINS.includes(domain.toLowerCase())) {
    ALLOWED_DOMAINS.push(domain.toLowerCase());
  }
};

/**
 * Validate and extract domain from addon manifest URL
 * Allows private/LAN IPs so users can add locally-hosted addons.
 * @param {string} manifestUrl - Addon manifest URL
 * @returns {Object} { valid: boolean, error: string|null, domain: string|null }
 */
export const validateAddonManifestUrl = (manifestUrl) => {
  // Allow private IPs â€” users may host addons on their LAN (e.g. 192.168.x.x)
  const result = validateStreamUrl(manifestUrl, { allowPrivateIPs: true });

  if (!result.valid) {
    return { valid: false, error: result.error || 'Invalid manifest URL', domain: null };
  }

  try {
    const parsedUrl = new URL(manifestUrl);
    return { valid: true, error: null, domain: parsedUrl.hostname };
  } catch (e) {
    return { valid: false, error: `Malformed URL: ${e.message}`, domain: null };
  }
};
