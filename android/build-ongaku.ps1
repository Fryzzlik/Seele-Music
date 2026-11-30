# Сборка Android-приложения Онгаку. Запуск: двойной клик по BUILD-APK.bat
# Инструменты (Java, Android SDK) лежат в %LOCALAPPDATA%\OngakuBuild.
# Ключ подписи: %LOCALAPPDATA%\OngakuBuild\signing\volna-release.p12
#  - если ключа там нет, создаётся новый (старое приложение перед установкой придётся удалить один раз);
#  - если ключ есть, а пароля нет — скрипт спросит пароль и сохранит его зашифрованным (только для этого пользователя Windows).
$ErrorActionPreference = 'Stop'
$tools = Join-Path $env:LOCALAPPDATA 'OngakuBuild'
$java = Get-ChildItem (Join-Path $tools 'x-jdk') -Directory | Select-Object -First 1 -ExpandProperty FullName
$buildTools = Get-ChildItem (Join-Path $tools 'x-build-tools') -Directory | Select-Object -First 1 -ExpandProperty FullName
$androidJar = Join-Path $tools 'x-platform\android-35\android.jar'
$signing = Join-Path $tools 'signing'
New-Item -ItemType Directory -Force $signing | Out-Null

$manifest = [xml](Get-Content -Raw -Encoding UTF8 (Join-Path $PSScriptRoot 'AndroidManifest.xml'))
$version = $manifest.manifest.GetAttribute('versionName','http://schemas.android.com/apk/res/android')
$output = Join-Path ([Environment]::GetFolderPath('UserProfile')) ("Downloads\Ongaku-Android-$version.apk")

$keyStore = Join-Path $signing 'volna-release.p12'
$passwordFile = Join-Path $signing 'signing-password.txt'
if ((Test-Path $keyStore) -and -not (Test-Path $passwordFile)) {
    $secure = Read-Host 'Пароль от ключа подписи volna-release.p12' -AsSecureString
    $secure | ConvertFrom-SecureString | Set-Content -LiteralPath $passwordFile
}
if (-not (Test-Path $keyStore)) {
    Write-Host 'Ключа подписи нет — будет создан новый. Перед установкой удали старое приложение Онгаку с телефона.' -ForegroundColor Yellow
}
try {
    & (Join-Path $PSScriptRoot 'build.ps1') -JavaPath $java -AndroidJar $androidJar -BuildTools $buildTools -Output $output -SigningDirectory $signing
    Write-Host ''
    Write-Host "Готово: $output" -ForegroundColor Green
    Write-Host "Сохрани папку $signing (ключ подписи) — без неё следующие версии не встанут поверх этой." -ForegroundColor Yellow
} catch {
    Write-Host "ОШИБКА: $($_.Exception.Message)" -ForegroundColor Red
}
Get-ChildItem $signing -Directory -Filter 'build-*' | Remove-Item -Recurse -Force -Confirm:$false -ErrorAction SilentlyContinue
Read-Host 'Нажми Enter, чтобы закрыть'
