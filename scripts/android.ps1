#requires -Version 7.4
[CmdletBinding()]
param([switch]$Offline,[switch]$Signed,[switch]$SkipWeb)
$ErrorActionPreference='Stop'
$project=Split-Path -Parent $PSScriptRoot
Push-Location -LiteralPath $project
try {
  if (Test-Path -LiteralPath .tools/java/bin/java.exe) { $env:JAVA_HOME=(Resolve-Path .tools/java).Path }
  if (Test-Path -LiteralPath .tools/sdk/platforms/android-36/android.jar) {
    $env:ANDROID_HOME=(Resolve-Path .tools/sdk).Path
    $env:ANDROID_USER_HOME="$project/.tools/android-user"
    $env:GRADLE_USER_HOME="$project/.tools/gradle"
  }
  if (!$env:JAVA_HOME -or !$env:ANDROID_HOME) {throw 'Set JAVA_HOME (JDK 21) and ANDROID_HOME (API 36).'}
  if ($Signed) {
    if (!$env:DINKSCOPE_KEYSTORE -or !$env:DINKSCOPE_STORE_PASSWORD -or !$env:DINKSCOPE_KEY_ALIAS -or !$env:DINKSCOPE_KEY_PASSWORD) { throw 'Configure all four DINKSCOPE signing variables for a signed build.' }
    if (![IO.Path]::IsPathFullyQualified($env:DINKSCOPE_KEYSTORE) -or !(Test-Path -LiteralPath $env:DINKSCOPE_KEYSTORE -PathType Leaf)) { throw 'Supply the absolute path to the upload keystore.' }
  } elseif ($env:DINKSCOPE_KEYSTORE) { throw 'Use -Signed to explicitly enable signing.' }
  if (!$SkipWeb) {
    npm.cmd run build
    if ($LASTEXITCODE) {throw 'Web build failed'}
  }
  if (!(Test-Path -LiteralPath dist/engine/pose.task)) {throw 'Missing local model'}
  ./node_modules/.bin/cap.cmd sync android
  if ($LASTEXITCODE) {throw 'Capacitor sync failed'}
  $out=(New-Item -Force -ItemType Directory -Path release/android).FullName
  # Release handoff must not reuse stale incremental DEX files after adding
  # a native Capacitor plugin. Development builds can still use Gradle directly.
  $tasks=@(':app:assembleDebug',':app:bundleRelease',':app:lintRelease',':app:testDebugUnitTest',':app:assembleDebugAndroidTest','--rerun-tasks','--no-daemon','--max-workers=4')
  if ($Offline) {$tasks+='--offline'}
  if ($project -match '[^\u0000-\u007f]') {
    $tasks+='-Pandroid.overridePathCheck=true'
    # Windows java.exe reads Gradle's @classpath file in the native code page.
    $tasks+='-Dorg.gradle.jvmargs=-Xmx1536m -Dfile.encoding=COMPAT'
  }
  Set-Location -LiteralPath android
  ./gradlew.bat @tasks
  if ($LASTEXITCODE) {throw 'Android build failed'}
  $ver=(Get-Content -Raw ../package.json | ConvertFrom-Json).version
  $apk="DinkScope-$ver-test.apk"
  $suffix=if ($Signed) {'upload'} else {'unsigned'}
  $bundle="DinkScope-$ver-$suffix.aab"
  Copy-Item -LiteralPath app/build/outputs/apk/debug/app-debug.apk -Destination "$out/$apk" -Force
  Copy-Item -LiteralPath app/build/outputs/bundle/release/app-release.aab -Destination "$out/$bundle" -Force
  Copy-Item -LiteralPath app/build/reports/lint-results-release.txt -Destination "$out/lint.txt" -Force
  & "$env:ANDROID_HOME/build-tools/36.0.0/apksigner.bat" verify --print-certs "$out/$apk"
  if ($LASTEXITCODE) {throw 'Debug APK signature check failed'}
  # The Windows aapt binary cannot open an absolute path containing CJK characters.
  $manifest=& "$env:ANDROID_HOME/build-tools/36.0.0/aapt.exe" dump badging "../release/android/$apk"
  $versionPattern = "versionName='" + [regex]::Escape($ver) + "'"
  if ($LASTEXITCODE -or !($manifest -match "targetSdkVersion:'36'") -or !($manifest -match $versionPattern)) {throw 'Unexpected APK version or manifest'}
  $mediaPermissions = @('CAMERA', 'RECORD_AUDIO', 'MODIFY_AUDIO_SETTINGS')
  $permissions = $manifest | ForEach-Object {
    if ($_ -match "^uses-permission[^:]*: name='android\.permission\.([^']+)'") { $Matches[1] }
  }
  if (!$permissions -or $manifest -match 'android\.permission\.INTERNET' -or (Compare-Object $mediaPermissions $permissions)) {throw 'Unexpected APK permissions'}
  $manifest | Set-Content "$out/apk-info.txt" -Encoding utf8
  if ($Signed) {
    $result=& "$env:JAVA_HOME/bin/jarsigner.exe" "-J-Duser.language=en" -verify "$out/$bundle"
    if ($LASTEXITCODE -or !($result -match 'jar verified')) { throw 'AAB signature could not be verified' }
  }
  Get-FileHash -Algorithm SHA256 -LiteralPath "$out/$apk","$out/$bundle" | ForEach-Object { $_.Hash+'  '+[IO.Path]::GetFileName($_.Path) } | Tee-Object -FilePath "$out/SHA256.txt"
} finally {
  Pop-Location
}
