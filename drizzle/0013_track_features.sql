-- Темп, громкость и «мат» треков Deezer для подбора «Моей волны».
-- Каждый трек спрашиваем у Deezer один раз и запоминаем: у Deezer строгий лимит запросов.
CREATE TABLE seele_track_features (
  id INTEGER PRIMARY KEY,
  bpm REAL NOT NULL DEFAULT 0,
  gain REAL,
  explicit INTEGER,
  at INTEGER NOT NULL
);
