#!/bin/bash

# Certificate Pin Extractor
# Usage: ./scripts/get-cert-pin.sh <domain>
# Example: ./scripts/get-cert-pin.sh real-debrid.com

set -e

if [ -z "$1" ]; then
    echo "Usage: $0 <domain>"
    echo "Example: $0 real-debrid.com"
    exit 1
fi

DOMAIN=$1
PORT=${2:-443}

echo "=========================================="
echo "Certificate Pin Extractor"
echo "=========================================="
echo "Domain: $DOMAIN"
echo "Port: $PORT"
echo ""

# Check if openssl is installed
if ! command -v openssl &> /dev/null; then
    echo "Error: openssl is not installed"
    echo "Install it with:"
    echo "  - macOS: brew install openssl"
    echo "  - Ubuntu/Debian: sudo apt-get install openssl"
    echo "  - Windows: Use Git Bash or WSL"
    exit 1
fi

echo "Connecting to $DOMAIN:$PORT..."
echo ""

# Get the server certificate pin
echo "1. Server Certificate Pin (Primary):"
echo "-----------------------------------"
SERVER_PIN=$(openssl s_client -servername "$DOMAIN" -connect "$DOMAIN:$PORT" < /dev/null 2>/dev/null | \
    openssl x509 -pubkey -noout | \
    openssl pkey -pubin -outform der | \
    openssl dgst -sha256 -binary | \
    openssl enc -base64)

if [ -z "$SERVER_PIN" ]; then
    echo "Error: Could not retrieve certificate pin"
    echo "Check that the domain is correct and accessible"
    exit 1
fi

echo "$SERVER_PIN"
echo ""

# Get certificate details
echo "2. Certificate Details:"
echo "----------------------"
openssl s_client -servername "$DOMAIN" -connect "$DOMAIN:$PORT" < /dev/null 2>/dev/null | \
    openssl x509 -noout -subject -issuer -dates

echo ""

# Try to get CA certificate pin (backup)
echo "3. CA Certificate Pin (Backup):"
echo "-------------------------------"
CA_PIN=$(openssl s_client -servername "$DOMAIN" -connect "$DOMAIN:$PORT" -showcerts < /dev/null 2>/dev/null | \
    sed -n '/-----BEGIN CERTIFICATE-----/,/-----END CERTIFICATE-----/p' | \
    awk '/-----BEGIN CERTIFICATE-----/{if(++count==2) flag=1} flag' | \
    openssl x509 -pubkey -noout 2>/dev/null | \
    openssl pkey -pubin -outform der 2>/dev/null | \
    openssl dgst -sha256 -binary 2>/dev/null | \
    openssl enc -base64 2>/dev/null)

if [ -z "$CA_PIN" ]; then
    echo "Could not retrieve CA certificate pin"
    echo "You may need to manually get the CA certificate"
else
    echo "$CA_PIN"
fi

echo ""
echo "=========================================="
echo "XML Configuration:"
echo "=========================================="
echo ""
echo "<domain-config>"
echo "    <domain includeSubdomains=\"true\">$DOMAIN</domain>"
echo "    <pin-set expiration=\"2025-12-31\">"
echo "        <!-- Primary certificate pin -->"
echo "        <pin digest=\"SHA-256\">$SERVER_PIN</pin>"
if [ -n "$CA_PIN" ]; then
echo "        <!-- Backup CA certificate pin -->"
echo "        <pin digest=\"SHA-256\">$CA_PIN</pin>"
else
echo "        <!-- Backup pin (get manually) -->"
echo "        <pin digest=\"SHA-256\">REPLACE_WITH_BACKUP_PIN=</pin>"
fi
echo "    </pin-set>"
echo "</domain-config>"
echo ""
echo "=========================================="
echo "IMPORTANT:"
echo "=========================================="
echo "1. Always include at least 2 pins (primary + backup)"
echo "2. Update expiration date to certificate expiry date"
echo "3. Test thoroughly before production release"
echo "4. Keep a secure record of your pins"
echo ""
echo "Add this configuration to:"
echo "android/app/src/main/res/xml/network_security_config.xml"
echo ""
