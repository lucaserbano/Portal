-- Calendário editorial por cliente + prévia do perfil do Instagram (só adições)

-- Data de publicação e capa de cada post (o tema é a "publicação")
ALTER TABLE themes ADD COLUMN publish_at INTEGER;
ALTER TABLE themes ADD COLUMN cover_key TEXT;
ALTER TABLE themes ADD COLUMN cover_size INTEGER NOT NULL DEFAULT 0;
CREATE INDEX idx_themes_publish ON themes(publish_at) WHERE publish_at IS NOT NULL;

-- Prévia do perfil: textos e números digitados à mão (a Meta preenche quando estiver conectada)
-- pinned_json: [{key,size}|null, ×3]   highlights_json: [{title,key,size}]
CREATE TABLE ig_profiles (
  client_id TEXT PRIMARY KEY REFERENCES clients(id) ON DELETE CASCADE,
  name TEXT NOT NULL DEFAULT '',
  bio TEXT NOT NULL DEFAULT '',
  link TEXT NOT NULL DEFAULT '',
  followers TEXT NOT NULL DEFAULT '',
  following TEXT NOT NULL DEFAULT '',
  posts_count TEXT NOT NULL DEFAULT '',
  avatar_key TEXT,
  avatar_size INTEGER NOT NULL DEFAULT 0,
  pinned_json TEXT NOT NULL DEFAULT '[null,null,null]',
  highlights_json TEXT NOT NULL DEFAULT '[]',
  updated_at INTEGER NOT NULL DEFAULT 0
);

-- Posts com data → calendário πύλη do iCloud (envia só o que mudou, como task_sync)
CREATE TABLE post_sync (
  theme_id TEXT PRIMARY KEY,
  hash TEXT NOT NULL,
  synced_at INTEGER NOT NULL
);
