# Seele Music

Исходники музыкального плеера Seele, сборки для Android и Windows и материалы проекта.

[Скачать установщики Windows и Android](https://github.com/Fryzzlik/Seele-Music/releases/latest)

[Скачать Seele для iPhone и iPad](https://github.com/Fryzzlik/Seele-Music/releases/tag/ios-v1.2)

## Что здесь

- `*.mjs` в корне — сервер на Cloudflare Workers (`worker.mjs` — маршруты `/api/...`).
- `dist/` — клиент сайта (обычные ES-модули без сборщика).
- `drizzle/` — миграции базы D1.
- `translations.psv` — переводы `русский|english|deutsch`.
- `android/` — исходники Android-приложения.
- [`android/upgrade-legacy/`](android/upgrade-legacy/) — исходники обновляемой части Android 4.7 и сборка на базе опубликованного APK.
- `desktop/` — приложение Windows и автообновление из GitHub Releases.
- `ios/` — приложение для iPhone и iPad с версией системы 16 или новее и офлайн-библиотекой.
- `tests/` — тесты (`node tests/<имя>.mjs`).

## Запуск

```
npm ci
node build.mjs
node preview.mjs   # локальный сайт: http://127.0.0.1:4317
```

Для своего Cloudflare Worker скопируй `wrangler.toml` в `wrangler.local.toml` и укажи собственные настройки Worker, D1 и домена. При загрузке используй `wrangler deploy --config wrangler.local.toml`. Секреты задаются через `wrangler secret put` с той же конфигурацией. Локальный запуск работает без этих настроек.

## Сборка для iPhone и iPad

На macOS с Xcode запусти `bash ios/build-ipa.sh` или запусти **Build Seele iOS IPA** в GitHub Actions. Для установки полученный IPA нужно подписать через AltStore или Sideloadly. Онлайн-плеер загружается с Seele, а сохранённое аудио и файлы из приложения «Файлы» доступны во вкладке «Офлайн».

## Подтверждение почты при регистрации

Для новых аккаунтов с паролем Seele отправляет через Resend шестизначный код. Код действует 10 минут. Пользователь может запросить новый код через минуту, а после пяти неверных попыток нужно получить новый. Существующие аккаунты и вход через Google работают как раньше.

Перед публикацией зарегистрируй домен отправителя в Resend и подтверди его DNS-записи. В Worker задай секреты `RESEND_API_KEY` и `SEELE_REGISTRATION_CODE_KEY` (случайный ключ, например 32 байта в шестнадцатеричном виде). Задай `SEELE_VERIFICATION_FROM` в настройках Worker как адрес с подтверждённого домена. Примени миграции D1, включая `0020_registration_codes.sql`, перед публикацией. Локальные тесты используют симуляцию отправки и не требуют ключей Resend.

## Воспроизведение в Windows

Для сборки с движком Seele 2.0.0 сначала импортируй инструменты из его архива. Из папки `desktop`:

```powershell
.\import-playback-tools.ps1 -Archive 'C:\путь\к\Seele-2.0.0-сборка-и-исходники.zip'
npm run build
```

Приложение использует встроенный движок для SoundCloud и YouTube. Если движок недоступен, приложение воспроизводит через веб-плеер.
