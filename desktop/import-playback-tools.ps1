param([Parameter(Mandatory = $true)][string]$Archive)

$ErrorActionPreference = 'Stop'
$archivePath = (Resolve-Path -LiteralPath $Archive).Path
$destination = Join-Path $PSScriptRoot 'playback-bin'
$prefix = 'Seele-2.0.0/Seele/resources/bin'
$names = 'yt-dlp.exe', 'ffmpeg.exe', 'node.exe', 'FFMPEG-GPLv3.txt', 'NODE-LICENSE.txt', 'THIRD-PARTY.txt', 'YTDLP-THIRD-PARTY.txt'
$members = $names | ForEach-Object { "$prefix/$_" }
New-Item -ItemType Directory -Force -Path $destination | Out-Null
& tar.exe -xf $archivePath -C $destination --strip-components 4 @members
if ($LASTEXITCODE -ne 0) { throw 'Не удалось извлечь инструменты из архива Seele 2.0.0.' }
