// Schema — idempotent (IF NOT EXISTS), applied on every server start.
//
// Games are written only once something is worth keeping (a finished non-buli
// hand, or a finished buli) and only when at least one seat has an account.
// `results` holds one row per player per settled unit (a non-buli hand, or a
// whole buli): net points (pairwise, the money at stake 1) and money (× stake).
// `pair_results` breaks each unit down into who paid whom, for per-opponent stats.
const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id            SERIAL PRIMARY KEY,
  username      TEXT NOT NULL,
  username_lc   TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- Profile setting: hide my hand from the sitting-out dealer (4 players) by default.
ALTER TABLE users ADD COLUMN IF NOT EXISTS hide_hand BOOLEAN NOT NULL DEFAULT false;

-- Custom announcement sounds: one clip per user per word (key = a clip name
-- from client/lib/voice.js PHRASES). Played to everyone at that user's table.
CREATE TABLE IF NOT EXISTS user_sounds (
  user_id    INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  key        TEXT NOT NULL,
  mime       TEXT NOT NULL,
  data       BYTEA NOT NULL,
  duration   REAL NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, key)
);

CREATE TABLE IF NOT EXISTS games (
  id         SERIAL PRIMARY KEY,
  room_code  TEXT NOT NULL,
  options    JSONB NOT NULL,
  n_players  INT NOT NULL,
  stake      NUMERIC NOT NULL,
  buli       BOOLEAN NOT NULL,
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS game_players (
  game_id INT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  pid     TEXT NOT NULL,
  user_id INT REFERENCES users(id) ON DELETE SET NULL,
  name    TEXT NOT NULL,
  seat    INT NOT NULL,
  PRIMARY KEY (game_id, pid)
);
CREATE INDEX IF NOT EXISTS game_players_user ON game_players(user_id);

CREATE TABLE IF NOT EXISTS hands (
  id           SERIAL PRIMARY KEY,
  game_id      INT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  buli_index   INT,
  n            INT NOT NULL,
  declarer_pid TEXT,
  contract     TEXT,
  entry        JSONB NOT NULL,
  played_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS hands_game ON hands(game_id);
-- Full replay of the hand (trimmed JSON, v1 — see _buildReplay in GameState.js).
ALTER TABLE hands ADD COLUMN IF NOT EXISTS replay JSONB;


CREATE TABLE IF NOT EXISTS results (
  id      SERIAL PRIMARY KEY,
  game_id INT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  unit    TEXT NOT NULL,
  unit_no INT NOT NULL,
  pid     TEXT NOT NULL,
  user_id INT REFERENCES users(id) ON DELETE SET NULL,
  points  NUMERIC NOT NULL,
  money   NUMERIC NOT NULL,
  detail  JSONB,
  at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS results_user ON results(user_id);
CREATE INDEX IF NOT EXISTS results_game ON results(game_id);

CREATE TABLE IF NOT EXISTS pair_results (
  id         SERIAL PRIMARY KEY,
  game_id    INT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  unit       TEXT NOT NULL,
  unit_no    INT NOT NULL,
  payee_pid  TEXT NOT NULL,
  payee_user INT REFERENCES users(id) ON DELETE SET NULL,
  payer_pid  TEXT NOT NULL,
  payer_user INT REFERENCES users(id) ON DELETE SET NULL,
  points     NUMERIC NOT NULL,
  money      NUMERIC NOT NULL,
  at         TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS pair_payee ON pair_results(payee_user);
CREATE INDEX IF NOT EXISTS pair_payer ON pair_results(payer_user);

-- Stake currency (per game) and the exchange-rate day each money row was
-- recorded on (fx_rates: units per 1 EUR, ECB daily reference rates).
CREATE TABLE IF NOT EXISTS fx_rates (
  day   DATE PRIMARY KEY,
  rates JSONB NOT NULL
);
ALTER TABLE games ADD COLUMN IF NOT EXISTS currency TEXT NOT NULL DEFAULT 'HUF';
ALTER TABLE results ADD COLUMN IF NOT EXISTS currency TEXT NOT NULL DEFAULT 'HUF';
ALTER TABLE results ADD COLUMN IF NOT EXISTS fx_day DATE;
ALTER TABLE pair_results ADD COLUMN IF NOT EXISTS currency TEXT NOT NULL DEFAULT 'HUF';
ALTER TABLE pair_results ADD COLUMN IF NOT EXISTS fx_day DATE;
`

module.exports = { SCHEMA }
