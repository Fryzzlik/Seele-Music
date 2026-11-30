# Seele Music

Исходники музыкального плеера Seele, сборки для Android и Windows и материалы проекта.

[Скачать архив проекта](https://github.com/Fryzzlik/Seele-Music/releases/latest/download/Seele-Music.zip)

## Что здесь

- `*.mjs` в корне — сервер на Cloudflare Workers (`worker.mjs` — маршруты `/api/...`).
- `dist/` — клиент сайта (обычные ES-модули без сборщика).
- `drizzle/` — миграции базы D1.
- `translations.psv` — переводы `русский|english|deutsch`.
- `android/` — исходники Android-приложения.
- `tests/` — тесты (`node tests/<имя>.mjs`).

## Запуск

```
node build.mjs
node preview.mjs   # локальный сайт: http://127.0.0.1:4317
```

Ключи (Stripe, секреты Cloudflare) в репозитории не хранятся — их задают через `wrangler secret put`.