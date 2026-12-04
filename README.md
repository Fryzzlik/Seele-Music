# Seele Music

Исходники музыкального плеера Seele, сборки для Android и Windows и материалы проекта.

[Скачать установщики Windows и Android](https://github.com/Fryzzlik/Seele-Music/releases/latest)

## Что здесь

- `*.mjs` в корне — сервер на Cloudflare Workers (`worker.mjs` — маршруты `/api/...`).
- `dist/` — клиент сайта (обычные ES-модули без сборщика).
- `drizzle/` — миграции базы D1.
- `translations.psv` — переводы `русский|english|deutsch`.
- `android/` — исходники Android-приложения.
- [`android/upgrade-legacy/`](android/upgrade-legacy/) — исходники обновляемой части Android 4.7 и сборка на базе опубликованного APK.
- `desktop/` — приложение Windows и автообновление из GitHub Releases.
- `ios/` — исходники экспериментального iOS-плеера с офлайн-библиотекой.
- `tests/` — тесты (`node tests/<имя>.mjs`).

## Запуск

```
npm ci
node build.mjs
node preview.mjs   # локальный сайт: http://127.0.0.1:4317
```

Для своего Cloudflare Worker скопируй `wrangler.toml` в `wrangler.local.toml` и укажи собственные настройки Worker, D1 и домена. При загрузке используй `wrangler deploy --config wrangler.local.toml`. Секреты задаются через `wrangler secret put` с той же конфигурацией. Локальный запуск работает без этих настроек.

## Воспроизведение в Windows

Для сборки с движком Seele 2.0.0 сначала импортируй инструменты из его архива. Из папки `desktop`:

```powershell
.\import-playback-tools.ps1 -Archive 'C:\путь\к\Seele-2.0.0-сборка-и-исходники.zip'
npm run build
```

Приложение использует встроенный движок для SoundCloud и YouTube. Если движок недоступен, приложение воспроизводит через веб-плеер.
