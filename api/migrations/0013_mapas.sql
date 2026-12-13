-- Mapas mentais: o mapa inteiro fica em data_json { v, nodes, comments, links }
CREATE TABLE mindmaps (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  data_json TEXT NOT NULL DEFAULT '{"v":1,"nodes":[],"comments":[],"links":[]}',
  position REAL NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
