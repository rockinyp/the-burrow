-- Who's talking (Tim, 2026-12-06): the wall's one remembered speaker. Tapping
-- a face on the groceries page sets it; Bob's lane reads it so every add
-- carries the asker's name instead of "Bob (voice)". One row, id 'speaker'.

CREATE TABLE IF NOT EXISTS grocery_speaker (
  id  TEXT PRIMARY KEY CHECK (id = 'speaker'),
  who TEXT NOT NULL,
  at  TEXT NOT NULL
);