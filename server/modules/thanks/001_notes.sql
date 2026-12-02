-- The Thankful Jar: notes of gratitude, dropped all week and read together at
-- the Friday Shabbat meal.
--
-- Every note is family content, keyed by the person who dropped it (the
-- "shared content, per-person state" pattern): one table, `author_id` the
-- only per-person column. `week_key` is the Friday the week's notes are read
-- at — a note dropped Saturday belongs to the coming Friday — so "this week"
-- is one query with no clock arithmetic at read time. `revealed_at` is the
-- archive: set when the family reads the week together, and a revealed week
-- stays readable forever in the jar's history.

CREATE TABLE thanks_notes (
  id TEXT PRIMARY KEY,
  author_id TEXT NOT NULL REFERENCES users(id),
  body TEXT NOT NULL,
  created_at TEXT NOT NULL,
  -- The Friday (YYYY-MM-DD, BURROW_TZ) this note's week is read at.
  week_key TEXT NOT NULL,
  -- NULL while the note waits in the jar; the instant the family read it.
  revealed_at TEXT
);

CREATE INDEX thanks_notes_week ON thanks_notes(week_key);
