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
    [string]$WebRoot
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
    Invoke-Tool $java @('-jar',$ApktoolJar,'d','-s','-p',$framework,'-o',$decoded,$BaseApk)
    if (!(Test-Path -LiteralPath "$decoded/classes.dex") -or
        !(Test-Path -LiteralPath "$decoded/assets/seele-engine/yt-dlp") -or
        !(Test-Path -LiteralPath "$decoded/assets/seele/pages/ru/index.html") -or
        !(Select-String -Quiet -SimpleMatch 'fm.volna.player.seele.updates' "$decoded/AndroidManifest.xml")) {
        throw 'Use the official Seele Android 4.7 APK as the base.'
    }

    $metadata = "$decoded/apktool.yml"
    $yaml = Get-Content -Raw -LiteralPath $metadata
    $yaml = $yaml -replace '(?m)^(\s*versionCode:\s*)\S+', ('${1}' + $VersionCode)
    $yaml = $yaml -replace '(?m)^(\s*versionName:\s*)\S+', ('${1}' + $Version)
    [IO.File]::WriteAllText($metadata, $yaml)

    Push-Location $WebRoot
    try { Invoke-Tool 'node' @('build.mjs') }
    finally { Pop-Location }
    $site = Join-Path $WebRoot 'dist'
    $offline = Join-Path $decoded 'assets/seele'
    foreach ($lang in @('ru','en','de')) {
        Get-ChildItem -LiteralPath "$site/public/_/$lang" -File | Copy-Item -Destination "$offline/ui/$lang"
        Copy-Item -LiteralPath "$site/app-pages/$lang/index.html" -Destination "$offline/pages/$lang/index.html"
    }
    Get-ChildItem -LiteralPath "$site/public/_/ru/assets" -File | Copy-Item -Destination "$offline/ui/assets"
    Copy-Item -LiteralPath "$PSScriptRoot/assets-src/offline.html" -Destination "$offline/offline.html"

    $sources = @(Get-ChildItem -LiteralPath "$PSScriptRoot/src" -Recurse -Filter '*.java' -File | ForEach-Object FullName)
    $sources += Join-Path $repo 'android/src/fm/volna/player/SeeleUpdates.java'
    Invoke-Tool (Join-Path $JavaHome 'bin/javac.exe') (@('--release','8','-encoding','UTF-8','-classpath',$AndroidJar,'-d',$classes) + $sources)
    $bridge = Join-Path $temp 'bridge.jar'
    Invoke-Tool (Join-Path $JavaHome 'bin/jar.exe') @('cf',$bridge,'-C',$classes,'.')
    Invoke-Tool (Join-Path $BuildTools 'd8.bat') @('--release','--min-api','26','--lib',$AndroidJar,'--output',$dex,$bridge)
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
