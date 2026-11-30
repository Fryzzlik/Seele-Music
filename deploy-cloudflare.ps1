# Ongaku -> Cloudflare. Запуск: двойной клик по START-DEPLOY.bat
$ErrorActionPreference = 'Continue'
Set-Location $PSScriptRoot
function Fail($msg) {
  Write-Host ''
  Write-Host "ОШИБКА: $msg" -ForegroundColor Red
  Write-Host 'Сделай скриншот этого окна и отправь Claude.' -ForegroundColor Yellow
  Read-Host 'Нажми Enter, чтобы закрыть'
  exit 1
}
function Refresh-Path {
  $env:Path = [Environment]::GetEnvironmentVariable('Path','Machine') + ';' + [Environment]::GetEnvironmentVariable('Path','User') + ';C:\Program Files\nodejs'
}
try {
  Write-Host '== 0/6 Проверяю Node.js ==' -ForegroundColor Cyan
  Refresh-Path
  if (-not (Get-Command node.exe -ErrorAction SilentlyContinue)) {
    Write-Host 'Node.js не найден, устанавливаю (может спросить разрешение Windows — нажми «Да»)...'
    if (-not (Get-Command winget.exe -ErrorAction SilentlyContinue)) { Fail 'Нет winget. Скачай Node.js LTS с https://nodejs.org, установи и запусти START-DEPLOY.bat снова.' }
    winget install --id OpenJS.NodeJS.LTS -e --accept-source-agreements --accept-package-agreements
    Refresh-Path
    if (-not (Get-Command node.exe -ErrorAction SilentlyContinue)) { Fail 'Node.js установился, но не найден. Закрой окно и запусти START-DEPLOY.bat ещё раз.' }
  }
  Write-Host ("Node.js " + (node.exe -v))
  $npx = 'npx.cmd'
  $wr = @('--yes','wrangler@4')

  Write-Host '== 1/6 Вход в Cloudflare (откроется браузер — нажми Allow) ==' -ForegroundColor Cyan
  $who = (& $npx @wr whoami 2>&1 | Out-String)
  if ($who -notmatch 'associated with the email') {
    & $npx @wr login
    if ($LASTEXITCODE) { Fail 'Не получилось войти в Cloudflare.' }
  }

  Write-Host '== 2/6 База данных D1 ==' -ForegroundColor Cyan
  $toml = [IO.File]::ReadAllText("$PSScriptRoot\wrangler.toml")
  if ($toml -match 'REPLACE_WITH_D1_ID') {
    $out = (& $npx @wr d1 create ongaku 2>&1 | Out-String)
    if ($out -notmatch '([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})') {
      $list = (& $npx @wr d1 list --json 2>&1 | Out-String)
      $obj = [regex]::Matches($list,'\{[^{}]*\}') | ForEach-Object { $_.Value } | Where-Object { $_ -match '"name":\s*"ongaku"' } | Select-Object -First 1
      if (-not ($obj -match '"uuid":\s*"([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})"')) { Write-Host $out; Write-Host $list; Fail 'Не удалось создать базу D1.' }
    }
    $toml = $toml -replace 'REPLACE_WITH_D1_ID', $Matches[1]
    [IO.File]::WriteAllText("$PSScriptRoot\wrangler.toml", $toml)
  }

  $toml = [IO.File]::ReadAllText("$PSScriptRoot\wrangler.toml")
  if ($toml -notmatch 'routes\s*=') {
    $toml = $toml -replace '(?m)^\[vars\]', "routes = [ { pattern = `"ongaku.vibe-code-project.online`", custom_domain = true } ]`r`n`r`n[vars]"
    [IO.File]::WriteAllText("$PSScriptRoot\wrangler.toml", $toml)
  }
  $toml = [IO.File]::ReadAllText("$PSScriptRoot\wrangler.toml")
  if ($toml -notmatch 'GOOGLE_CLIENT_ID') {
    $toml = $toml -replace '(?m)^VOLNA_OWNER_ID = "owner"', "VOLNA_OWNER_ID = `"owner`"`r`nVOLNA_ADMIN_EMAIL = `"gajdardaniil025@gmail.com`"`r`nGOOGLE_CLIENT_ID = `"489271910829-t8lg8bcabhdvkp0h99cs69bpnbf7rj5r.apps.googleusercontent.com`""
    [IO.File]::WriteAllText("$PSScriptRoot\wrangler.toml", $toml)
  }
  $toml = [IO.File]::ReadAllText("$PSScriptRoot\wrangler.toml")
  if ($toml -notmatch 'nodejs_compat') {
    $toml = $toml -replace '(?m)^(compatibility_date = .*)$', "`$1`r`ncompatibility_flags = [`"nodejs_compat`"]"
  }
  if ($toml -notmatch '(?m)^\[ai\]') { $toml = $toml.TrimEnd() + "`r`n`r`n[ai]`r`nbinding = `"AI`"`r`n" }
  if ($toml -notmatch '(?m)^\[assets\]') { $toml = $toml.TrimEnd() + "`r`n`r`n[assets]`r`ndirectory = `"./dist/public`"`r`n" }
  if ($toml -notmatch 'DeviceHub') { $toml = $toml.TrimEnd() + "`r`n`r`n[[durable_objects.bindings]]`r`nname = `"DEVICES`"`r`nclass_name = `"DeviceHub`"`r`n`r`n[[migrations]]`r`ntag = `"devices-v1`"`r`nnew_sqlite_classes = [`"DeviceHub`"]`r`n" }
  [IO.File]::WriteAllText("$PSScriptRoot\wrangler.toml", $toml)
  Write-Host '== 3/6 Таблицы ==' -ForegroundColor Cyan
  & $npx @wr d1 migrations apply ongaku --remote
  if ($LASTEXITCODE) { Fail 'Не получилось создать таблицы.' }

  Write-Host '== 4/6 Сборка ==' -ForegroundColor Cyan
  if (-not (Test-Path "$PSScriptRoot\node_modules\acorn")) { npm.cmd install --no-audit --no-fund }
  node.exe build.mjs
  if ($LASTEXITCODE) { Fail 'Сборка не удалась.' }

  Write-Host '== 5/6 Публикация ==' -ForegroundColor Cyan
  & $npx @wr deploy
  if ($LASTEXITCODE) { Fail 'Публикация не удалась.' }

  Write-Host '== 6/6 Секреты ==' -ForegroundColor Cyan
  $codeFile = "$PSScriptRoot\OWNER-CODE.txt"
  if (-not (Test-Path $codeFile)) {
    $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
    $bytes = New-Object byte[] 32; $rng.GetBytes($bytes)
    $secret = -join ($bytes | ForEach-Object { $_.ToString('x2') })
    $code = -join (1..12 | ForEach-Object { $b = New-Object byte[] 1; do { $rng.GetBytes($b) } while ($b[0] -ge 250); $b[0] % 10 })
    $secret | & $npx @wr secret put VOLNA_INVITE_SECRET
    if ($LASTEXITCODE) { Fail 'Не удалось сохранить секрет.' }
    $code | & $npx @wr secret put VOLNA_OWNER_CODE
    if ($LASTEXITCODE) { Fail 'Не удалось сохранить код владельца.' }
    [IO.File]::WriteAllText($codeFile, "Код владельца для входа на сайт: $code`r`n")
  }
  Write-Host ''
  Write-Host ([IO.File]::ReadAllText($codeFile)) -ForegroundColor Green
  Write-Host 'Готово! Адрес сайта — в строке https://ongaku....workers.dev выше.' -ForegroundColor Green
  Read-Host 'Нажми Enter, чтобы закрыть'
} catch {
  Fail $_.Exception.Message
}
