CREATE TABLE wallets (
  player_id TEXT PRIMARY KEY REFERENCES players(id),
  available INTEGER NOT NULL CHECK (available >= 0),
  held INTEGER NOT NULL CHECK (held >= 0)
) STRICT;
INSERT INTO wallets
SELECT id, available, held + blackjack_held + roulette_held FROM players;
CREATE TRIGGER wallet_created AFTER INSERT ON players BEGIN
  INSERT INTO wallets VALUES (NEW.id, NEW.available, NEW.held + NEW.blackjack_held + NEW.roulette_held);
END;
CREATE TRIGGER wallet_changed AFTER UPDATE OF available, held, blackjack_held, roulette_held ON players BEGIN
  UPDATE wallets SET available = NEW.available, held = NEW.held + NEW.blackjack_held + NEW.roulette_held
  WHERE player_id = NEW.id;
END;

CREATE TABLE ledger_new (
  sequence INTEGER PRIMARY KEY,
  player_id TEXT NOT NULL REFERENCES players(id),
  table_id TEXT REFERENCES game_tables(id),
  round_id TEXT REFERENCES rounds(id),
  kind TEXT NOT NULL CHECK (kind IN ('signup', 'hold', 'unready', 'leave', 'disconnect', 'settlement', 'top_up')),
  available_delta INTEGER NOT NULL,
  held_delta INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  roulette_round_id INTEGER REFERENCES roulette_rounds(id)
) STRICT;
INSERT INTO ledger_new SELECT * FROM chip_transactions;
DROP TABLE chip_transactions;
ALTER TABLE ledger_new RENAME TO chip_transactions;
CREATE VIEW ledger AS SELECT * FROM chip_transactions;
CREATE TRIGGER ledger_no_update BEFORE UPDATE ON chip_transactions BEGIN
  SELECT RAISE(ABORT, 'Ledger entries are append-only');
END;
CREATE TRIGGER ledger_no_delete BEFORE DELETE ON chip_transactions BEGIN
  SELECT RAISE(ABORT, 'Ledger entries are append-only');
END;
CREATE TRIGGER ledger_no_replace BEFORE INSERT ON chip_transactions
WHEN EXISTS (SELECT 1 FROM chip_transactions WHERE sequence = NEW.sequence) BEGIN
  SELECT RAISE(ABORT, 'Ledger entries are append-only');
END;

CREATE TABLE bets (
  round_id TEXT NOT NULL REFERENCES rounds(id),
  player_id TEXT NOT NULL REFERENCES players(id),
  wager INTEGER NOT NULL CHECK (wager > 0),
  payout INTEGER NOT NULL CHECK (payout >= 0),
  PRIMARY KEY (round_id, player_id)
) STRICT;

CREATE TABLE round_proofs (
  id TEXT PRIMARY KEY,
  table_id TEXT NOT NULL,
  game TEXT NOT NULL,
  seed TEXT NOT NULL,
  commitment TEXT NOT NULL,
  committed_at INTEGER NOT NULL,
  started_at INTEGER,
  settled_at INTEGER,
  result TEXT CHECK (json_valid(result))
) STRICT;
CREATE UNIQUE INDEX next_round_proof ON round_proofs(table_id) WHERE started_at IS NULL;
CREATE UNIQUE INDEX active_round_proof ON round_proofs(table_id) WHERE started_at IS NOT NULL AND settled_at IS NULL;
ALTER TABLE roulette_rounds ADD COLUMN proof_id TEXT REFERENCES round_proofs(id);

ALTER TABLE game_tables ADD COLUMN closed INTEGER NOT NULL DEFAULT 0 CHECK (closed IN (0, 1));
CREATE TABLE closed_roulette (id INTEGER PRIMARY KEY CHECK (id = 1)) STRICT;
CREATE TABLE action_requests (
  actor TEXT NOT NULL,
  key TEXT NOT NULL,
  payload TEXT NOT NULL,
  PRIMARY KEY (actor, key)
) STRICT;
