# Certificate Pinning Setup Guide

## Overview

Certificate pinning is a security technique that validates server SSL certificates against known good certificates. This prevents Man-in-the-Middle (MITM) attacks where an attacker intercepts network traffic using a fraudulent certificate.

## Why Certificate Pinning?

Without certificate pinning, your app trusts any certificate signed by a system-trusted Certificate Authority (CA). If an attacker:
- Compromises a CA
- Installs a rogue CA certificate on the device
- Uses a proxy with a self-signed certificate

They can intercept and decrypt your app's HTTPS traffic, stealing API keys and user data.

Certificate pinning solves this by validating that the server's certificate matches a specific known certificate or public key.

## Implementation Status

✅ **Android**: Certificate pinning is configured via `network_security_config.xml`
⚠️ **iOS**: Certificate pinning requires custom implementation (see iOS section below)

## Android Certificate Pinning

### Step 1: Get Certificate Pins

You need to obtain the SHA-256 hash of the server's public key. Use one of these methods:

#### Method A: Using OpenSSL (Recommended)

```bash
# Replace DOMAIN with your actual domain (e.g., real-debrid.com)
openssl s_client -servername DOMAIN -connect DOMAIN:443 < /dev/null 2>/dev/null | \
  openssl x509 -pubkey -noout | \
  openssl pkey -pubin -outform der | \
  openssl dgst -sha256 -binary | \
  openssl enc -base64
```

Example for real-debrid.com:
```bash
openssl s_client -servername real-debrid.com -connect real-debrid.com:443 < /dev/null 2>/dev/null | \
  openssl x509 -pubkey -noout | \
  openssl pkey -pubin -outform der | \
  openssl dgst -sha256 -binary | \
  openssl enc -base64
```

#### Method B: Using Chrome DevTools

1. Open Chrome and navigate to `https://DOMAIN`
2. Open DevTools (F12) → Security tab
3. Click "View certificate"
4. Export certificate as `.cer` file
5. Run:
```bash
openssl x509 -in cert.cer -pubkey -noout | \
  openssl pkey -pubin -outform der | \
  openssl dgst -sha256 -binary | \
  openssl enc -base64
```

#### Method C: Using Online Tools

⚠️ **Not recommended for production** - Use only for testing

- https://www.ssllabs.com/ssltest/ (provides certificate details)
- https://report-uri.com/home/pkp_hash (calculates pin from certificate)

### Step 2: Get Backup Pins

**CRITICAL**: Always include at least 2 pins per domain:
1. **Primary pin**: Current certificate
2. **Backup pin**: Next certificate OR CA certificate

Without backup pins, your app will break when the server rotates certificates!

#### Option A: Pin the CA Certificate (Recommended)

Get the CA certificate pin (this rarely changes):

```bash
# Get the CA certificate
openssl s_client -servername DOMAIN -connect DOMAIN:443 -showcerts < /dev/null 2>/dev/null | \
  sed -n '/-----BEGIN CERTIFICATE-----/,/-----END CERTIFICATE-----/p' | \
  tail -n +2 | \
  openssl x509 -pubkey -noout | \
  openssl pkey -pubin -outform der | \
  openssl dgst -sha256 -binary | \
  openssl enc -base64
```

#### Option B: Contact the Service Provider

Ask the service provider (Real-Debrid, AllDebrid, etc.) for:
- Current certificate pin
- Next certificate pin (for rotation)
- Certificate expiration date

### Step 3: Update network_security_config.xml

Edit `android/app/src/main/res/xml/network_security_config.xml`:

```xml
<domain-config>
    <domain includeSubdomains="true">real-debrid.com</domain>
    <pin-set expiration="2025-12-31">
        <!-- Primary certificate pin -->
        <pin digest="SHA-256">ACTUAL_PIN_HASH_HERE=</pin>
        <!-- Backup pin (CA cert or next cert) -->
        <pin digest="SHA-256">BACKUP_PIN_HASH_HERE=</pin>
    </pin-set>
</domain-config>
```

### Step 4: Recommended Domains to Pin

For the ADM app, consider pinning these critical services:

1. **Debrid Services** (handles user API keys):
   - `real-debrid.com`
   - `alldebrid.com`
   - `premiumize.me`

2. **Critical Stremio Addons** (optional, for enhanced security):
   - `strem.io` (includes v3-cinemeta.strem.io)
   - `torrentio.strem.fun`
   - `elfhosted.com` (includes mediafusion, comet)

3. **Your Backend API** (if you add one):
   - `api.yourdomain.com`

### Step 5: Set Expiration Date

Set the `expiration` attribute to the certificate's expiration date (or earlier):

```xml
<pin-set expiration="2025-12-31">
```

The app will ignore pins after this date, allowing certificate rotation without app updates.

### Step 6: Test Certificate Pinning

#### Test 1: Valid Certificate (Should Work)

```bash
# Build and run the app
npm run android

# Try to access a pinned domain
# The app should work normally
```

#### Test 2: Invalid Certificate (Should Fail)

Use a proxy with a self-signed certificate (e.g., Charles Proxy, mitmproxy):

```bash
# Install mitmproxy
pip install mitmproxy

# Start proxy
mitmproxy -p 8080

# Configure Android device to use proxy
# Try to access a pinned domain
# The app should REJECT the connection
```

Expected behavior: Network requests to pinned domains should fail with SSL error.

#### Test 3: Certificate Rotation

1. Remove the primary pin (keep only backup pin)
2. Rebuild and test
3. App should still work (using backup pin)

## iOS Certificate Pinning

iOS requires custom implementation using `NSURLSession` or a library like `TrustKit`.

### Option 1: Using TrustKit (Recommended)

1. Install TrustKit:
```bash
cd ios
pod 'TrustKit'
pod install
```

2. Configure in `AppDelegate.m`:
```objc
#import <TrustKit/TrustKit.h>

- (BOOL)application:(UIApplication *)application didFinishLaunchingWithOptions:(NSDictionary *)launchOptions
{
  NSDictionary *trustKitConfig = @{
    kTSKSwizzleNetworkDelegates: @YES,
    kTSKPinnedDomains: @{
      @"real-debrid.com": @{
        kTSKPublicKeyHashes: @[
          @"ACTUAL_PIN_HASH_HERE",
          @"BACKUP_PIN_HASH_HERE"
        ],
        kTSKEnforcePinning: @YES,
        kTSKIncludeSubdomains: @YES
      }
    }
  };
  
  [TrustKit initSharedInstanceWithConfiguration:trustKitConfig];
  
  // ... rest of your code
}
```

### Option 2: Manual Implementation

See iOS documentation for implementing certificate pinning with `NSURLSession`:
https://developer.apple.com/documentation/foundation/url_loading_system/handling_an_authentication_challenge

## Troubleshooting

### App Can't Connect After Pinning

**Cause**: Incorrect pin or missing backup pin

**Solution**:
1. Verify pins are correct (re-run OpenSSL command)
2. Ensure you have at least 2 pins
3. Check expiration date hasn't passed
4. Test with pinning temporarily disabled

### App Breaks After Certificate Rotation

**Cause**: No backup pin configured

**Solution**:
1. Add CA certificate pin as backup
2. Contact service provider for next certificate pin
3. Set appropriate expiration date

### How to Temporarily Disable Pinning

For testing only, comment out the `<domain-config>` blocks:

```xml
<!--
<domain-config>
    <domain includeSubdomains="true">real-debrid.com</domain>
    <pin-set expiration="2025-12-31">
        <pin digest="SHA-256">...</pin>
    </pin-set>
</domain-config>
-->
```

**Never disable pinning in production builds!**

## Security Best Practices

1. ✅ **Always include backup pins** (minimum 2 pins per domain)
2. ✅ **Pin critical domains only** (debrid services, your backend)
3. ✅ **Set expiration dates** (prevents app breakage after cert rotation)
4. ✅ **Test thoroughly** before production release
5. ✅ **Monitor certificate expiration** (set reminders)
6. ✅ **Document your pins** (keep a secure record)
7. ❌ **Don't pin too many domains** (increases maintenance burden)
8. ❌ **Don't use online tools for production** (security risk)
9. ❌ **Don't forget backup pins** (will break app on cert rotation)

## Monitoring and Maintenance

### Certificate Expiration Monitoring

Set up monitoring for certificate expiration:

```bash
# Check certificate expiration
echo | openssl s_client -servername DOMAIN -connect DOMAIN:443 2>/dev/null | \
  openssl x509 -noout -dates
```

### Recommended Schedule

- **3 months before expiration**: Get new certificate pins
- **2 months before expiration**: Update app with new pins
- **1 month before expiration**: Release app update
- **After expiration**: Old pins ignored (if expiration date set correctly)

## Example: Complete Configuration

Here's a complete example for Real-Debrid:

```xml
<domain-config>
    <domain includeSubdomains="true">real-debrid.com</domain>
    <pin-set expiration="2025-12-31">
        <!-- Current certificate pin (expires 2025-12-31) -->
        <pin digest="SHA-256">abc123...xyz=</pin>
        <!-- CA certificate pin (backup, rarely changes) -->
        <pin digest="SHA-256">def456...uvw=</pin>
    </pin-set>
</domain-config>
```

## Resources

- [Android Network Security Config](https://developer.android.com/training/articles/security-config)
- [OWASP Certificate Pinning](https://owasp.org/www-community/controls/Certificate_and_Public_Key_Pinning)
- [TrustKit for iOS](https://github.com/datatheorem/TrustKit)
- [SSL Labs Server Test](https://www.ssllabs.com/ssltest/)

## Support

If you encounter issues with certificate pinning:

1. Check the troubleshooting section above
2. Verify pins are correct using OpenSSL
3. Test with pinning temporarily disabled
4. Check Android logcat for SSL errors: `adb logcat | grep -i ssl`

For production issues, contact the service provider for certificate details.
