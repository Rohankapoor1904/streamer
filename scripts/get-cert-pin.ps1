# Certificate Pin Extractor (PowerShell)
# Usage: .\scripts\get-cert-pin.ps1 <domain>
# Example: .\scripts\get-cert-pin.ps1 real-debrid.com

param(
    [Parameter(Mandatory=$true)]
    [string]$Domain,
    [int]$Port = 443
)

Write-Host "==========================================" -ForegroundColor Cyan
Write-Host "Certificate Pin Extractor" -ForegroundColor Cyan
Write-Host "==========================================" -ForegroundColor Cyan
Write-Host "Domain: $Domain"
Write-Host "Port: $Port"
Write-Host ""

# Check if OpenSSL is available
$opensslPath = Get-Command openssl -ErrorAction SilentlyContinue

if (-not $opensslPath) {
    Write-Host "Error: OpenSSL is not installed or not in PATH" -ForegroundColor Red
    Write-Host ""
    Write-Host "Install OpenSSL:" -ForegroundColor Yellow
    Write-Host "  - Windows: Download from https://slproweb.com/products/Win32OpenSSL.html"
    Write-Host "  - Or use Git Bash (includes OpenSSL)"
    Write-Host "  - Or use WSL (Windows Subsystem for Linux)"
    exit 1
}

Write-Host "Connecting to ${Domain}:${Port}..." -ForegroundColor Yellow
Write-Host ""

try {
    # Get the server certificate
    Write-Host "1. Server Certificate Pin (Primary):" -ForegroundColor Green
    Write-Host "-----------------------------------"
    
    $certData = & openssl s_client -servername $Domain -connect "${Domain}:${Port}" 2>$null | Out-String
    $cert = $certData | & openssl x509 -pubkey -noout 2>$null | Out-String
    $pubkey = $cert | & openssl pkey -pubin -outform der 2>$null
    $hash = $pubkey | & openssl dgst -sha256 -binary 2>$null
    $serverPin = $hash | & openssl enc -base64 2>$null
    
    if ([string]::IsNullOrWhiteSpace($serverPin)) {
        Write-Host "Error: Could not retrieve certificate pin" -ForegroundColor Red
        Write-Host "Check that the domain is correct and accessible"
        exit 1
    }
    
    Write-Host $serverPin.Trim()
    Write-Host ""
    
    # Get certificate details
    Write-Host "2. Certificate Details:" -ForegroundColor Green
    Write-Host "----------------------"
    
    $certDetails = $certData | & openssl x509 -noout -subject -issuer -dates 2>$null
    Write-Host $certDetails
    Write-Host ""
    
    # XML Configuration
    Write-Host "==========================================" -ForegroundColor Cyan
    Write-Host "XML Configuration:" -ForegroundColor Cyan
    Write-Host "==========================================" -ForegroundColor Cyan
    Write-Host ""
    Write-Host "<domain-config>"
    Write-Host "    <domain includeSubdomains=`"true`">$Domain</domain>"
    Write-Host "    <pin-set expiration=`"2025-12-31`">"
    Write-Host "        <!-- Primary certificate pin -->"
    Write-Host "        <pin digest=`"SHA-256`">$($serverPin.Trim())</pin>"
    Write-Host "        <!-- Backup pin (get CA cert or next cert) -->"
    Write-Host "        <pin digest=`"SHA-256`">REPLACE_WITH_BACKUP_PIN=</pin>"
    Write-Host "    </pin-set>"
    Write-Host "</domain-config>"
    Write-Host ""
    
    Write-Host "==========================================" -ForegroundColor Cyan
    Write-Host "IMPORTANT:" -ForegroundColor Yellow
    Write-Host "==========================================" -ForegroundColor Cyan
    Write-Host "1. Always include at least 2 pins (primary + backup)"
    Write-Host "2. Update expiration date to certificate expiry date"
    Write-Host "3. Test thoroughly before production release"
    Write-Host "4. Keep a secure record of your pins"
    Write-Host ""
    Write-Host "Add this configuration to:" -ForegroundColor Yellow
    Write-Host "android/app/src/main/res/xml/network_security_config.xml"
    Write-Host ""
    
} catch {
    Write-Host "Error: $_" -ForegroundColor Red
    Write-Host ""
    Write-Host "Troubleshooting:" -ForegroundColor Yellow
    Write-Host "1. Check that OpenSSL is properly installed"
    Write-Host "2. Verify the domain is correct and accessible"
    Write-Host "3. Try using Git Bash or WSL instead"
    exit 1
}
