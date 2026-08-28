$ErrorActionPreference = 'Stop'
$env:JAVA_HOME = 'C:\Users\Deepak\.gradle\jdks\eclipse_adoptium-17-amd64-windows.2'
$env:ANDROID_HOME = 'C:\Users\Deepak\AppData\Local\Android\Sdk'
$env:GRADLE_USER_HOME = Join-Path $PSScriptRoot '.gradle'

# Keep Gradle cache inside the project so wrapper/lock files are always writable
# even when user profile resolution is restricted.
if (-not (Test-Path $env:GRADLE_USER_HOME)) {
    New-Item -ItemType Directory -Path $env:GRADLE_USER_HOME -Force | Out-Null
}

Write-Output "JAVA_HOME=$env:JAVA_HOME"
Write-Output "ANDROID_HOME=$env:ANDROID_HOME"
Write-Output "GRADLE_USER_HOME=$env:GRADLE_USER_HOME"
# Show java version
try { & "$env:JAVA_HOME\bin\java.exe" -version } catch { Write-Output "java not executable at $env:JAVA_HOME\bin\java.exe" }

# Stop OneDrive before building so it cannot lock the output APK mid-build
Write-Output 'Pausing OneDrive sync...'
Stop-Process -Name "OneDrive" -Force -ErrorAction SilentlyContinue
Start-Sleep -Seconds 2

# Clear old APK so Gradle never hits a locked-file error
function Try-ClearOldApks($releaseDir) {
    if (-not (Test-Path $releaseDir)) { return $true }
    $maxAttempts = 5
    for ($i = 1; $i -le $maxAttempts; $i++) {
        try {
            $apks = Get-ChildItem -Path (Join-Path $releaseDir '*.apk') -ErrorAction SilentlyContinue
            if (-not $apks) { Write-Output 'No APKs to remove.'; return $true }
            foreach ($f in $apks) {
                Remove-Item -LiteralPath $f.FullName -Force -ErrorAction Stop
            }
            # confirm
            $remaining = Get-ChildItem -Path (Join-Path $releaseDir '*.apk') -ErrorAction SilentlyContinue
            if (-not $remaining) { Write-Output 'Cleared old APKs.'; return $true }
        } catch {
            Write-Output ("Attempt {0}: failed to delete APKs: {1}" -f $i, $_.Exception.Message)
            # Try stopping OneDrive to release locks, if present
            if (Get-Process -Name OneDrive -ErrorAction SilentlyContinue) {
                Write-Output 'Stopping OneDrive to release file locks...'
                Stop-Process -Name OneDrive -Force -ErrorAction SilentlyContinue
            }
            Start-Sleep -Seconds (2 * $i)
        }
    }
    Write-Output 'Failed to delete old APKs after retries.'
    return $false
}

$releaseDir = Join-Path $PSScriptRoot 'android\app\build\outputs\apk\release'
if (-not (Try-ClearOldApks $releaseDir)) {
    Write-Output "Error: Could not clear old APKs in $releaseDir. Close any programs that may be holding the files (OneDrive, Explorer, antivirus), then re-run the script."
    exit 1
}

# Run Gradle assembleRelease
$env:NODE_ENV = 'production'
Set-Location -Path (Join-Path $PSScriptRoot 'android')
Write-Output 'Running: .\gradlew.bat assembleRelease --no-daemon'
& .\gradlew.bat assembleRelease --no-daemon
$buildExit = $LASTEXITCODE

# Restart OneDrive after build (only if the exe exists)
Write-Output 'Restarting OneDrive (if available)...'
$oneDriveExe = Join-Path $env:LOCALAPPDATA 'Microsoft\OneDrive\OneDrive.exe'
if (Test-Path $oneDriveExe) {
    try {
        Start-Process $oneDriveExe -ErrorAction SilentlyContinue
        Write-Output 'OneDrive restarted.'
    } catch {
        Write-Output "Could not start OneDrive: $($_.Exception.Message)"
    }
} else {
    Write-Output "OneDrive executable not found at $oneDriveExe; skipping restart."
}

if ($buildExit -ne 0) { exit $buildExit }
Write-Output 'Build complete.'
