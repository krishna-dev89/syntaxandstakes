ALTER TABLE players ADD COLUMN blackjack_held INTEGER NOT NULL DEFAULT 0 CHECK (blackjack_held >= 0);

CREATE TABLE game_tables_new (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  game TEXT NOT NULL CHECK (game IN ('high-card', 'dice-duel', 'blackjack')),
  capacity INTEGER NOT NULL CHECK (
    (game = 'high-card' AND capacity BETWEEN 2 AND 4) OR
    (game = 'dice-duel' AND capacity = 2) OR
    (game = 'blackjack' AND capacity BETWEEN 1 AND 4)
  ),
  stake INTEGER NOT NULL CHECK (
    (game IN ('high-card', 'dice-duel') AND stake = 25) OR
    (game = 'blackjack' AND stake BETWEEN 2 AND 100 AND stake % 2 = 0)
  )
) STRICT;
INSERT INTO game_tables_new SELECT * FROM game_tables ORDER BY rowid;
DROP TABLE game_tables;
ALTER TABLE game_tables_new RENAME TO game_tables;
INSERT INTO game_tables VALUES ('blackjack', 'The Green Room', 'blackjack', 4, 50);

CREATE TABLE blackjack_games (
  table_id TEXT PRIMARY KEY REFERENCES game_tables(id),
  state TEXT NOT NULL CHECK (json_valid(state)),
  due_at INTEGER
) STRICT;
CREATE INDEX blackjack_due ON blackjack_games(due_at) WHERE due_at IS NOT NULL;
