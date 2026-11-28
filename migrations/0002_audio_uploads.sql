CREATE TABLE IF NOT EXISTS audio_uploads (
  key TEXT PRIMARY KEY,
  size INTEGER NOT NULL CHECK (size > 0),
  content_type TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS audio_upload_chunks (
  key TEXT NOT NULL,
  chunk_index INTEGER NOT NULL CHECK (chunk_index >= 0),
  data BLOB NOT NULL,
  PRIMARY KEY (key, chunk_index),
  FOREIGN KEY (key) REFERENCES audio_uploads(key) ON DELETE CASCADE
);
