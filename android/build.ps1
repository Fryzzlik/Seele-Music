param(
    [Parameter(Mandatory)][string]$JavaPath,
    [Parameter(Mandatory)][string]$AndroidJar,
    [Parameter(Mandatory)][string]$BuildTools,
    [Parameter(Mandatory)][string]$Output,
    [Parameter(Mandatory)][string]$SigningDirectory
)

$ErrorActionPreference = 'Stop'
$env:JAVA_HOME = $JavaPath
$env:PATH = (Join-Path $JavaPath 'bin') + [IO.Path]::PathSeparator + $env:PATH

function Invoke-BuildTool([string]$Executable, [string[]]$Arguments) {
    # Предупреждения в stderr не считаем ошибкой (Windows PowerShell 5.1 иначе останавливает сборку), смотрим только код выхода.
    $previous = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    try { & $Executable @Arguments 2>&1 | ForEach-Object { "$_" } } finally { $ErrorActionPreference = $previous }
    if ($LASTEXITCODE -ne 0) { throw "Android build tool failed: $Executable ($LASTEXITCODE)" }
}

$stage = Join-Path $SigningDirectory ('build-' + [guid]::NewGuid().ToString('N'))
$classes = Join-Path $stage 'classes'
$generated = Join-Path $stage 'generated'
$dex = Join-Path $stage 'dex'
New-Item -ItemType Directory -Path $classes,$generated,$dex -Force | Out-Null
New-Item -ItemType Directory -Path (Split-Path $Output -Parent) -Force | Out-Null
$resources = Join-Path $stage 'resources.zip'
$unsigned = Join-Path $stage 'unsigned.apk'
$aligned = Join-Path $stage 'aligned.apk'
$aapt = Join-Path $BuildTools 'aapt2.exe'
Invoke-BuildTool $aapt @('compile','--dir',(Join-Path $PSScriptRoot 'res'),'-o',$resources)
Invoke-BuildTool $aapt @('link','-I',$AndroidJar,'--manifest',(Join-Path $PSScriptRoot 'AndroidManifest.xml'),
    '--java',$generated,'-o',$unsigned,$resources)
$sources = @(Get-ChildItem -LiteralPath (Join-Path $PSScriptRoot 'src'),$generated -Filter '*.java' -File -Recurse |
    ForEach-Object FullName)
Invoke-BuildTool (Join-Path $JavaPath 'bin/javac.exe') (@('--release','8','-encoding','UTF-8','-classpath',$AndroidJar,'-d',$classes) + $sources)
Push-Location $classes
try {
    Invoke-BuildTool (Join-Path $JavaPath 'bin/jar.exe') @('cf',(Join-Path $stage 'app.jar'),'-C',$classes,'.')
} finally { Pop-Location }
Invoke-BuildTool (Join-Path $BuildTools 'd8.bat') @('--release','--min-api','26','--lib',$AndroidJar,
    '--output',$dex,(Join-Path $stage 'app.jar'))
$archivePath = Join-Path $stage 'unpacked'
New-Item -ItemType Directory -Path $archivePath | Out-Null
Copy-Item -LiteralPath $unsigned -Destination (Join-Path $archivePath 'app.apk')
Push-Location $dex
try {
    Invoke-BuildTool (Join-Path $BuildTools 'aapt.exe') @('add',(Join-Path $archivePath 'app.apk'),'classes.dex')
} finally { Pop-Location }
Invoke-BuildTool (Join-Path $BuildTools 'zipalign.exe') @('-f','4',(Join-Path $archivePath 'app.apk'),$aligned)

$passwordFile = Join-Path $SigningDirectory 'signing-password.txt'
$keyStore = Join-Path $SigningDirectory 'volna-release.p12'
if (!(Test-Path -LiteralPath $keyStore)) {
    $password = [guid]::NewGuid().ToString('N')
    $env:VOLNA_ANDROID_SIGNING_PASS = $password
    Invoke-BuildTool (Join-Path $JavaPath 'bin/keytool.exe') @('-genkeypair','-noprompt','-keystore',$keyStore,
        '-storetype','PKCS12','-storepass:env','VOLNA_ANDROID_SIGNING_PASS','-alias','volna','-keyalg','RSA',
        '-keysize','3072','-validity','10000','-dname','CN=Volna FM')
    $password | ConvertTo-SecureString -AsPlainText -Force | ConvertFrom-SecureString |
        Set-Content -LiteralPath $passwordFile
} else {
    $secured = (Get-Content -Raw -LiteralPath $passwordFile).Trim() | ConvertTo-SecureString
    # Работает и в Windows PowerShell 5.1 (там нет -AsPlainText).
    $env:VOLNA_ANDROID_SIGNING_PASS = [Runtime.InteropServices.Marshal]::PtrToStringBSTR(
        [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secured))
}
try {
    Invoke-BuildTool (Join-Path $BuildTools 'apksigner.bat') @('sign','--ks',$keyStore,
        '--ks-key-alias','volna','--ks-pass','env:VOLNA_ANDROID_SIGNING_PASS','--out',$Output,$aligned)
} finally { Remove-Item Env:VOLNA_ANDROID_SIGNING_PASS -ErrorAction SilentlyContinue }
Invoke-BuildTool (Join-Path $BuildTools 'apksigner.bat') @('verify','--verbose',$Output)
