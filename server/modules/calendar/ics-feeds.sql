-- calendar/004: allow ICS mirror feeds.
--
-- The two Google feeds ('family', 'work') are now joined by feeds discovered
-- in the environment — one per BURROW_CAL_ICS_<NAME>_URL, id lowercased —
-- which mirror any calendar that publishes .ics (Proton's secret share links).
-- A CHECK naming the two Google ids could not admit them, and a SQLite CHECK
-- is only editable by rebuilding the table, so: new shape, rows carried, old
-- dropped, renamed. `-- @no-transaction` per server/db.ts: the rebuild needs
-- PRAGMA foreign_keys=OFF, which is a no-op inside a transaction.

-- @no-transaction
BEGIN;

CREATE TABLE calendar_feeds_004 (
  -- 'family' is the shared house calendar; 'work' is bound to one person;
  -- an ICS mirror feed carries the lowercased env name (e.g. 'tim').
  id TEXT PRIMARY KEY,
  person_id TEXT REFERENCES users(id),
  label TEXT NOT NULL,
  account_email TEXT,
  state TEXT NOT NULL
    CHECK (state IN ('not_connected', 'connected', 'disconnected', 'paused')),
  last_synced_at TEXT,
  last_error TEXT,
  paused_at TEXT,
  -- Backoff bookkeeping. Deliberately NOT part of the shared contract: the
  -- family sees `stale`, the Keeper sees `last_error`.
  attempts INTEGER NOT NULL DEFAULT 0,
  next_attempt_at INTEGER,
  updated_at TEXT NOT NULL
);

INSERT INTO calendar_feeds_004
  (id, person_id, label, account_email, state, last_synced_at, last_error,
   paused_at, attempts, next_attempt_at, updated_at)
SELECT id, person_id, label, account_email, state, last_synced_at, last_error,
       paused_at, attempts, next_attempt_at, updated_at
  FROM calendar_feeds;

DROP TABLE calendar_feeds;
ALTER TABLE calendar_feeds_004 RENAME TO calendar_feeds;

COMMIT;
