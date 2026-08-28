@echo off
REM Temporarily set JAVA_HOME to Android Studio's JBR and run Gradle
set "JAVA_HOME=C:\Program Files\Android\Android Studio\jbr"
set "PATH=%JAVA_HOME%\bin;%PATH%"
echo JAVA_HOME=%JAVA_HOME%
java -version
cd android
gradlew.bat assembleRelease --stacktrace
exit /b %ERRORLEVEL%
