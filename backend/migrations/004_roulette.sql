ALTER TABLE players ADD COLUMN roulette_held INTEGER NOT NULL DEFAULT 0 CHECK (roulette_held >= 0);

CREATE TABLE roulette_rounds (
  id INTEGER PRIMARY KEY,
  seq INTEGER NOT NULL UNIQUE,
  phase TEXT NOT NULL CHECK (phase IN ('betting_open', 'no_more_bets', 'spinning', 'result')),
  phase_started_at INTEGER NOT NULL,
  phase_ends_at INTEGER NOT NULL,
  spin_started_at INTEGER,
  winning_number INTEGER CHECK (winning_number BETWEEN 0 AND 36),
  CHECK (phase_ends_at > phase_started_at),
  CHECK ((phase IN ('spinning', 'result')) = (winning_number IS NOT NULL)),
  CHECK ((winning_number IS NULL) = (spin_started_at IS NULL))
) STRICT;

CREATE TABLE roulette_bets (
  id INTEGER PRIMARY KEY,
  round_id INTEGER NOT NULL REFERENCES roulette_rounds(id),
  player_id TEXT NOT NULL REFERENCES players(id),
  request_key TEXT NOT NULL,
  selection TEXT NOT NULL CHECK (json_valid(selection)),
  wager INTEGER NOT NULL CHECK (wager > 0),
  payout INTEGER CHECK (payout >= 0),
  UNIQUE (player_id, request_key)
) STRICT;
CREATE INDEX roulette_round_bets ON roulette_bets(round_id);
ALTER TABLE chip_transactions ADD COLUMN roulette_round_id INTEGER REFERENCES roulette_rounds(id);
