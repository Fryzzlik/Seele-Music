-- История проверок для страницы status.seele-music.cc (раз в 5 минут, храним 7 дней).
-- 1 — работает, 0 — нет; ms — время ответа сайта.
CREATE TABLE seele_status_checks (
  at INTEGER PRIMARY KEY,
  site INTEGER NOT NULL,
  database INTEGER NOT NULL,
  youtube INTEGER NOT NULL,
  soundcloud INTEGER NOT NULL,
  spotify INTEGER NOT NULL,
  wave INTEGER NOT NULL,
  ms INTEGER
);
