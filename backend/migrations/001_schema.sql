CREATE TABLE players (
  id TEXT PRIMARY KEY,
  nickname TEXT NOT NULL,
  nickname_key TEXT NOT NULL UNIQUE,
  available INTEGER NOT NULL CHECK (available >= 0),
  held INTEGER NOT NULL CHECK (held IN (0, 25))
) STRICT;

CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  player_id TEXT NOT NULL REFERENCES players(id),
  expires_at INTEGER NOT NULL
) STRICT;

CREATE TABLE game_tables (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  game TEXT NOT NULL CHECK (game IN ('high-card', 'dice-duel')),
  capacity INTEGER NOT NULL CHECK (
    (game = 'high-card' AND capacity BETWEEN 2 AND 4) OR
    (game = 'dice-duel' AND capacity = 2)
  ),
  stake INTEGER NOT NULL CHECK (stake = 25)
) STRICT;

CREATE TABLE seats (
  player_id TEXT PRIMARY KEY REFERENCES players(id),
  table_id TEXT NOT NULL REFERENCES game_tables(id),
  position INTEGER NOT NULL CHECK (position BETWEEN 1 AND 4),
  ready INTEGER NOT NULL DEFAULT 0 CHECK (ready IN (0, 1)),
  recover_at INTEGER,
  UNIQUE (table_id, position)
) STRICT;

CREATE TABLE rounds (
  sequence INTEGER PRIMARY KEY,
  id TEXT NOT NULL UNIQUE,
  table_id TEXT NOT NULL REFERENCES game_tables(id),
  result TEXT NOT NULL CHECK (json_valid(result)),
  settled_at INTEGER NOT NULL
) STRICT;
CREATE INDEX rounds_table ON rounds(table_id, sequence DESC);

CREATE TABLE chip_transactions (
  sequence INTEGER PRIMARY KEY,
  player_id TEXT NOT NULL REFERENCES players(id),
  table_id TEXT REFERENCES game_tables(id),
  round_id TEXT REFERENCES rounds(id),
  kind TEXT NOT NULL CHECK (kind IN ('signup', 'hold', 'unready', 'leave', 'disconnect', 'settlement')),
  available_delta INTEGER NOT NULL,
  held_delta INTEGER NOT NULL,
  created_at INTEGER NOT NULL
) STRICT;

CREATE TABLE ready_requests (
  player_id TEXT NOT NULL REFERENCES players(id),
  key TEXT NOT NULL,
  table_id TEXT NOT NULL REFERENCES game_tables(id),
  ready INTEGER NOT NULL CHECK (ready IN (0, 1)),
  PRIMARY KEY (player_id, key)
) STRICT;
