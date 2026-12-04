$ErrorActionPreference = 'Stop'

# Dynamically resolve JAVA_HOME (prioritize JDK 17 for AGP/Kotlin runtime compatibility)
$candidateJavaHomes = @(
    'C:\Users\Deepak\.gradle\jdks\eclipse_adoptium-17-amd64-windows.2',
    'C:\Users\rohan\.gradle\jdks\eclipse_adoptium-17-amd64-windows.2',
    "$env:USERPROFILE\.gradle\jdks\eclipse_adoptium-17-amd64-windows.2",
    $env:JAVA_HOME,
    'C:\Program Files\Android\Android Studio\jbr'
)
foreach ($jh in $candidateJavaHomes) {
    if ($jh -and (Test-Path $jh)) {
        $env:JAVA_HOME = $jh
        break
    }
}

# Dynamically resolve ANDROID_HOME
$candidateAndroidHomes = @(
    $env:ANDROID_HOME,
    'C:\Users\Deepak\AppData\Local\Android\Sdk',
    'C:\Users\rohan\AppData\Local\Android\Sdk',
    "$env:USERPROFILE\AppData\Local\Android\Sdk"
)
foreach ($ah in $candidateAndroidHomes) {
    if ($ah -and (Test-Path $ah)) {
        $env:ANDROID_HOME = $ah
        break
    }
}

# Ensure android/local.properties has the matching sdk.dir
if ($env:ANDROID_HOME) {
    $localProp = Join-Path $PSScriptRoot 'android\local.properties'
    $sdkDirVal = ($env:ANDROID_HOME -replace '\\', '/')
    Set-Content -Path $localProp -Value "sdk.dir=$sdkDirVal"
}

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

# Clean stale Metro/AAPT2 packaged raw resources AND merged/processed resource dirs
# so deleted generated/res never gets paired with a stale mergeReleaseResources cache.
Write-Output 'Clearing stale packaged resources...'
$staleResDirs = @(
    (Join-Path $PSScriptRoot 'android\app\build\generated\res'),
    (Join-Path $PSScriptRoot 'android\app\build\intermediates\packaged_res'),
    (Join-Path $PSScriptRoot 'android\app\build\intermediates\merged_res\release'),
    (Join-Path $PSScriptRoot 'android\app\build\intermediates\processed_res\release'),
    (Join-Path $PSScriptRoot 'android\app\build\intermediates\linked_resources_binary_format\release'),
    (Join-Path $PSScriptRoot 'android\app\build\intermediates\optimized_processed_res\release'),
    (Join-Path $PSScriptRoot 'android\app\build\intermediates\incremental')
)
foreach ($dir in $staleResDirs) {
    if (Test-Path $dir) {
        Remove-Item -LiteralPath $dir -Recurse -Force -ErrorAction SilentlyContinue
    }
}

# Pre-clean nodejs-assets dead files, desktop prebuilds, and documentation bloat
Write-Output 'Pruning dead files, desktop binaries and docs from nodejs-assets...'
Get-ChildItem -Path (Join-Path $PSScriptRoot 'nodejs-assets\nodejs-project\node_modules') -Recurse -Directory -Filter 'prebuilds' -ErrorAction SilentlyContinue | ForEach-Object { Remove-Item $_.FullName -Recurse -Force -ErrorAction SilentlyContinue }
Get-ChildItem -Path (Join-Path $PSScriptRoot 'nodejs-assets\nodejs-project\node_modules') -Directory -Force -ErrorAction SilentlyContinue | Where-Object { $_.Name -like '.ignored_*' } | ForEach-Object { Remove-Item $_.FullName -Recurse -Force -ErrorAction SilentlyContinue }
Get-ChildItem -Path (Join-Path $PSScriptRoot 'nodejs-assets\nodejs-project\node_modules') -Recurse -Include *.map,*.d.ts,*.md,*.markdown,webtorrent.chromeapp.js,webtorrent.min.js,simplepeer.min.js,simplewebsocket.min.js -Force -ErrorAction SilentlyContinue | ForEach-Object { Remove-Item $_.FullName -Force -ErrorAction SilentlyContinue }
Remove-Item (Join-Path $PSScriptRoot 'nodejs-assets\nodejs-project\package-lock.json') -Force -ErrorAction SilentlyContinue
Remove-Item (Join-Path $PSScriptRoot 'nodejs-assets\nodejs-project\pnpm-lock.yaml') -Force -ErrorAction SilentlyContinue

# Run Gradle assembleRelease without build-cache so deleted generated/res can never
# pull an incomplete cached mergeReleaseResources artifact lacking icon TTF fonts.
$env:NODE_ENV = 'production'
Set-Location -Path (Join-Path $PSScriptRoot 'android')
Write-Output 'Running: .\gradlew.bat assembleRelease --no-daemon --no-build-cache'
& .\gradlew.bat assembleRelease --no-daemon --no-build-cache "-Dorg.gradle.java.home=$env:JAVA_HOME"
$buildExit = $LASTEXITCODE

if ($buildExit -eq 0) {
    Write-Output 'Verifying packaged icon/font TTF assets in release APKs...'
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $builtApks = Get-ChildItem -Path (Join-Path $releaseDir '*.apk') -ErrorAction SilentlyContinue
    if (-not $builtApks) {
        Write-Error "No release APKs found in $releaseDir"
        $buildExit = 1
    } else {
        foreach ($apk in $builtApks) {
            $zip = [System.IO.Compression.ZipFile]::OpenRead($apk.FullName)
            try {
                $bundleEntry = $zip.Entries | Where-Object { $_.FullName -eq 'assets/index.android.bundle' }
                $resFonts = @($zip.Entries | Where-Object { $_.FullName -match '^res/.*\.ttf$' })
                $largeResFonts = @($resFonts | Where-Object { $_.Length -ge 50000 })
                if (-not $bundleEntry -or $bundleEntry.Length -le 0) {
                    Write-Error "Missing assets/index.android.bundle in $($apk.Name)"
                    $buildExit = 1
                    break
                }
                if ($resFonts.Count -lt 15 -or $largeResFonts.Count -lt 10) {
                    Write-Error "Missing bundled vector-icon/Inter TTF fonts in $($apk.Name) (found $($resFonts.Count) .ttf files, $($largeResFonts.Count) >= 50KB)"
                    $buildExit = 1
                    break
                }
                Write-Output ("  [OK] {0}: bundle={1} bytes, resTtf={2} (large={3})" -f $apk.Name, $bundleEntry.Length, $resFonts.Count, $largeResFonts.Count)
            } finally {
                $zip.Dispose()
            }
        }
    }
}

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
