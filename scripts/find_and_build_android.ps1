Write-Host "Finding Java and building Android APK..."

# Check if java is already on PATH
if (Get-Command java -ErrorAction SilentlyContinue) {
    Write-Host "java is available on PATH"
    java -version
    if (Get-Command javac -ErrorAction SilentlyContinue) { javac -version }
} else {
    Write-Host "java not found on PATH — searching common install locations..."
    $found = $null
    $roots = @('C:\Program Files', 'C:\Program Files (x86)')
    foreach ($r in $roots) {
        try {
            $found = Get-ChildItem -Path $r -Filter java.exe -Recurse -ErrorAction SilentlyContinue | Where-Object { $_.FullName -match 'jdk|openjdk|jre|java-?11|jbr' } | Select-Object -First 1
            if ($found) { break }
        } catch {}
    }

    if (-not $found) {
        Write-Host "Checking Android Studio embedded JBR/JRE locations..."
        $paths = @(
            'C:\Program Files\Android\Android Studio\jbr\bin\java.exe',
            'C:\Program Files\Android\Android Studio\jre\bin\java.exe',
            'C:\Program Files\Android\Android Studio\jbr\jre\bin\java.exe'
        )
        foreach ($p in $paths) { if (Test-Path $p) { $found = Get-Item $p; break } }
    }

    if (-not $found) {
        Write-Host "No java installation found in common locations. Please install JDK or set JAVA_HOME."
        exit 2
    }

    $javaHome = Split-Path -Parent $found.FullName
    $javaHome = Split-Path -Parent $javaHome
    Write-Host "Found java.exe at: $($found.FullName)"
    Write-Host "Setting JAVA_HOME to: $javaHome"
    $env:JAVA_HOME = $javaHome
    $env:Path = "$env:JAVA_HOME\bin;" + $env:Path
    java -version
    if (Get-Command javac -ErrorAction SilentlyContinue) { javac -version }
}

# Run Gradle build
if (-not (Test-Path "android\gradlew.bat")) {
    Write-Host "gradlew.bat not found in android folder. Are you in the project root?"
    exit 4
}

Push-Location android
try {
    Write-Host "Starting ./gradlew assembleRelease..."
    & .\gradlew.bat assembleRelease
    $exitCode = $LASTEXITCODE
} catch {
    Write-Host "Gradle execution failed: $_"
    $exitCode = 3
}
Pop-Location
exit $exitCode
