param(
    [Parameter(Mandatory)][string]$BaseApk,
    [Parameter(Mandatory)][string]$ApktoolJar,
    [Parameter(Mandatory)][string]$AndroidJar,
    [Parameter(Mandatory)][string]$BuildTools,
    [Parameter(Mandatory)][string]$JavaHome,
    [Parameter(Mandatory)][string]$Output,
    [ValidatePattern('^\d+\.\d+(\.\d+)?$')][string]$Version = '4.7',
    [ValidateRange(35,2100000000)][int]$VersionCode = 35,
    [string]$KeyStore,
    [string]$KeyAlias,
    [string]$WebRoot,
    [string]$CoreSmaliRoot
)

$ErrorActionPreference = 'Stop'
function Invoke-Tool([string]$Executable, [string[]]$Arguments) {
    & $Executable @Arguments
    if ($LASTEXITCODE -ne 0) { throw "$Executable exited with code $LASTEXITCODE." }
}

$BaseApk = (Resolve-Path -LiteralPath $BaseApk).Path
$ApktoolJar = (Resolve-Path -LiteralPath $ApktoolJar).Path
$AndroidJar = (Resolve-Path -LiteralPath $AndroidJar).Path
$BuildTools = (Resolve-Path -LiteralPath $BuildTools).Path
$JavaHome = (Resolve-Path -LiteralPath $JavaHome).Path
$Output = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($Output)
if ($Output -eq $BaseApk -or (Test-Path -LiteralPath $Output)) { throw 'Choose a new output file.' }
if ($KeyStore) {
    $KeyStore = (Resolve-Path -LiteralPath $KeyStore).Path
    if (!$KeyAlias -or !$env:SEELE_APK_KEYSTORE_PASSWORD) { throw 'Provide KeyAlias and set SEELE_APK_KEYSTORE_PASSWORD.' }
}

$repo = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '../..')).Path
if (!$WebRoot) { $WebRoot = $repo }
$WebRoot = (Resolve-Path -LiteralPath $WebRoot).Path
if ($CoreSmaliRoot) { $CoreSmaliRoot = (Resolve-Path -LiteralPath $CoreSmaliRoot).Path }
$tempRoot = (Resolve-Path -LiteralPath ([IO.Path]::GetTempPath())).Path.TrimEnd('\','/')
$temp = Join-Path $tempRoot ('seele-android-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $temp | Out-Null
$originalJavaHome = $env:JAVA_HOME
try {
    $env:JAVA_HOME = $JavaHome
    $java = Join-Path $JavaHome 'bin/java.exe'
    $decoded = Join-Path $temp 'decoded'
    $framework = Join-Path $temp 'framework'
    $classes = Join-Path $temp 'classes'
    $dex = Join-Path $temp 'dex'
    New-Item -ItemType Directory -Path $framework,$classes,$dex | Out-Null
    Invoke-Tool $java @('-jar',$ApktoolJar,'d','-p',$framework,'-o',$decoded,$BaseApk)
    $service = "$decoded/smali/fm/volna/player/PlaybackService.smali"
    if (!(Test-Path -LiteralPath $service) -or
        !(Test-Path -LiteralPath "$decoded/assets/seele-engine/yt-dlp") -or
        !(Test-Path -LiteralPath "$decoded/assets/seele/pages/ru/index.html") -or
        !(Select-String -Quiet -SimpleMatch 'fm.volna.player.seele.updates' "$decoded/AndroidManifest.xml")) {
        throw 'Use the official Seele Android 4.7 APK as the base.'
    }

    # Keep Android's automatic volume ducking for short prompts. Full focus loss still pauses playback.
    $source = [IO.File]::ReadAllText($service)
    $focusSetting = [regex]'(?m)^    invoke-virtual \{v0, v1\}, Landroid/media/AudioFocusRequest\$Builder;->setWillPauseWhenDucked\(Z\)Landroid/media/AudioFocusRequest\$Builder;\r?$'
    if ($focusSetting.Matches($source).Count -ne 1) { throw 'Unexpected audio focus implementation in base APK.' }
    if ($source -notmatch '(?m)^    const/4 v1, 0x0\r?\n(?:\r?\n)*    invoke-virtual \{v0, v1\}, Landroid/media/AudioFocusRequest\$Builder;->setWillPauseWhenDucked') {
        $source = $focusSetting.Replace($source, { param($match) "    const/4 v1, 0x0`n" + $match.Value })
        [IO.File]::WriteAllText($service, $source)
    }
    if ($CoreSmaliRoot) {
        $files = @(Get-ChildItem -LiteralPath $CoreSmaliRoot -File -Filter '*.smali')
        if (!$files.Count) { throw 'The core override directory contains no Smali files.' }
        $files | Copy-Item -Destination (Split-Path -Parent $service) -Force
    }

    $metadata = "$decoded/apktool.yml"
    $yaml = Get-Content -Raw -LiteralPath $metadata
    $yaml = $yaml -replace '(?m)^(\s*versionCode:\s*)\S+', ('${1}' + $VersionCode)
    $yaml = $yaml -replace '(?m)^(\s*versionName:\s*)\S+', ('${1}' + $Version)
    [IO.File]::WriteAllText($metadata, $yaml)

    # Direct message notifications (SeeleMessages.java).
    $manifestPath = "$decoded/AndroidManifest.xml"
    $manifest = [IO.File]::ReadAllText($manifestPath)
    if (!$manifest.Contains('.SeeleMessages$Receiver')) {
        $permissions = '<uses-permission android:name="android.permission.POST_NOTIFICATIONS"/>' +
            '<uses-permission android:name="com.google.android.c2dm.permission.RECEIVE"/>' +
            '<queries><package android:name="com.google.android.gms"/></queries>'
        $components = '<receiver android:name=".SeeleMessages$Receiver" android:exported="true" android:permission="com.google.android.c2dm.permission.SEND">' +
            '<intent-filter><action android:name="com.google.android.c2dm.intent.RECEIVE"/></intent-filter></receiver>' +
            '<activity android:name=".SeeleMessages$Open" android:exported="false" android:theme="@android:style/Theme.NoDisplay"' +
            ' android:taskAffinity="" android:excludeFromRecents="true" android:noHistory="true"/>'
        $start = $manifest.IndexOf('<application')
        $end = $manifest.IndexOf('</application>')
        if ($start -lt 0 -or $end -lt $start) { throw 'Unexpected manifest in base APK.' }
        $manifest = $manifest.Insert($end, $components).Insert($start, $permissions)
        [IO.File]::WriteAllText($manifestPath, $manifest)
    }

    # Yandex Music sign-in (SeeleYandex.java) runs in its own process with its own WebView data.
    $manifest = [IO.File]::ReadAllText($manifestPath)
    if (!$manifest.Contains('.SeeleYandex"')) {
        $activity = '<activity android:name=".SeeleYandex" android:exported="false" android:process=":yandex" android:excludeFromRecents="true"' +
            ' android:theme="@android:style/Theme.Material.NoActionBar" android:windowSoftInputMode="adjustResize"' +
            ' android:configChanges="keyboard|keyboardHidden|orientation|screenSize|smallestScreenSize|screenLayout|uiMode|density|fontScale"/>'
        $manifest = $manifest.Insert($manifest.IndexOf('</application>'), $activity)
        [IO.File]::WriteAllText($manifestPath, $manifest)
    }

    Push-Location $WebRoot
    try { Invoke-Tool 'node' @('build.mjs') }
    finally { Pop-Location }
    $site = Join-Path $WebRoot 'dist'
    $offline = Join-Path $decoded 'assets/seele'
    foreach ($lang in @('ru','en','de')) {
        # The site keeps old copies such as app-294.js for open tabs.
        # The offline player needs only the newest ones and those that other files import.
        Get-ChildItem -LiteralPath "$offline/ui/$lang" -File | Remove-Item -Force
        $files = @(Get-ChildItem -LiteralPath "$site/public/_/$lang" -File)
        $newest = @{}
        foreach ($file in $files) {
            if ($file.Name -match '^(.+)-(\d+)(\.(?:js|css))$') {
                $name = $Matches[1] + $Matches[3]
                if (!$newest.ContainsKey($name) -or [int]$Matches[2] -gt $newest[$name]) { $newest[$name] = [int]$Matches[2] }
            }
        }
        $kept = @($files | Where-Object { $_.Name -notmatch '^(.+)-(\d+)(\.(?:js|css))$' -or [int]$Matches[2] -eq $newest[$Matches[1] + $Matches[3]] })
        do {
            $before = $kept.Count
            $used = @($kept | Where-Object { $_.Extension -in '.js','.css' } | ForEach-Object {
                [regex]::Matches([IO.File]::ReadAllText($_.FullName), '\./([\w-]+\.(?:js|css))') | ForEach-Object { $_.Groups[1].Value } })
            $kept += @($files | Where-Object { $_.Name -in $used -and $_.Name -notin $kept.Name })
        } while ($kept.Count -gt $before)
        $kept | Copy-Item -Destination "$offline/ui/$lang"
        Copy-Item -LiteralPath "$site/app-pages/$lang/index.html" -Destination "$offline/pages/$lang/index.html"
    }
    Get-ChildItem -LiteralPath "$site/public/_/ru/assets" -File | Copy-Item -Destination "$offline/ui/assets"
    Copy-Item -LiteralPath "$PSScriptRoot/assets-src/yandex-run.js" -Destination "$offline/yandex-run.js"
    Copy-Item -LiteralPath (Join-Path $repo 'desktop/yandex-import.cjs') -Destination "$offline/yandex-import.js"
    Copy-Item -LiteralPath "$PSScriptRoot/assets-src/offline.html" -Destination "$offline/offline.html"

    $sources = @(Get-ChildItem -LiteralPath "$PSScriptRoot/src" -Recurse -Filter '*.java' -File | ForEach-Object FullName)
    $sources += Join-Path $repo 'android/src/fm/volna/player/SeeleUpdates.java'
    Invoke-Tool (Join-Path $JavaHome 'bin/javac.exe') (@('--release','8','-encoding','UTF-8','-classpath',$AndroidJar,'-d',$classes) + $sources)
    $bridge = Join-Path $temp 'bridge.jar'
    Invoke-Tool (Join-Path $JavaHome 'bin/jar.exe') @('cf',$bridge,'-C',$classes,'.')
    Invoke-Tool (Join-Path $BuildTools 'd8.bat') @('--release','--min-api','26','--lib',$AndroidJar,'--output',$dex,$bridge)
    $legacyBridge = "$decoded/smali_classes2"
    if (Test-Path -LiteralPath $legacyBridge) {
        $resolvedBridge = (Resolve-Path -LiteralPath $legacyBridge).Path
        $resolvedDecoded = (Resolve-Path -LiteralPath $decoded).Path
        if ((Split-Path -Parent $resolvedBridge) -ne $resolvedDecoded) { throw 'Unexpected bridge location.' }
        Move-Item -LiteralPath $resolvedBridge -Destination "$temp/original-bridge"
    }
    Copy-Item -LiteralPath "$dex/classes.dex" -Destination "$decoded/classes2.dex" -Force

    $unsigned = Join-Path $temp 'unsigned.apk'
    $aligned = Join-Path $temp 'aligned.apk'
    Invoke-Tool $java @('-jar',$ApktoolJar,'b','-p',$framework,'-o',$unsigned,$decoded)
    Invoke-Tool (Join-Path $BuildTools 'zipalign.exe') @('-P','16','-f','4',$unsigned,$aligned)
    New-Item -ItemType Directory -Force -Path (Split-Path -Parent $Output) | Out-Null
    if ($KeyStore) {
        $signer = Join-Path $BuildTools 'apksigner.bat'
        Invoke-Tool $signer @('sign','--ks',$KeyStore,'--ks-key-alias',$KeyAlias,'--ks-pass','env:SEELE_APK_KEYSTORE_PASSWORD','--out',$Output,$aligned)
        Invoke-Tool $signer @('verify',$Output)
    } else {
        Copy-Item -LiteralPath $aligned -Destination $Output
    }
    Write-Output $Output
} finally {
    $env:JAVA_HOME = $originalJavaHome
    $resolvedTemp = (Resolve-Path -LiteralPath $temp).Path
    if ((Split-Path -Parent $resolvedTemp) -eq $tempRoot -and (Split-Path -Leaf $resolvedTemp) -match '^seele-android-[0-9a-f]{32}$') {
        Remove-Item -LiteralPath $resolvedTemp -Recurse -Force
    }
}
