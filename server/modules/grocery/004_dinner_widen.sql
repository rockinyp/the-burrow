-- Dinner, widened for AnyList's meal plan (the sync lane, anylist.ts).
--
-- The line is still one per house day, but AnyList can hand the sync a joined
-- day — a meal beside a dessert — and its longest placed title is 87 letters,
-- so `dish` holds 120 now. `via` gains 'anylist': a line the sync wrote can be
-- replaced or cleared by the next sync, while a line typed on a phone or said
-- to Pat stays a person's own word, never clobbered by the mirror.
--
-- SQLite cannot widen a CHECK in place, so the table is rebuilt while
-- foreign-key enforcement is paused, exactly as 002_flatten rebuilt the items.

-- @no-transaction

PRAGMA foreign_keys = OFF;

BEGIN IMMEDIATE;

CREATE TABLE grocery_dinners_new (
  day    TEXT PRIMARY KEY
           CHECK (day GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]-[0-3][0-9]'),
  dish   TEXT NOT NULL
           CHECK (length(dish) BETWEEN 1 AND 120 AND dish = trim(dish)),
  via    TEXT NOT NULL CHECK (via IN ('phone', 'voice', 'anylist')),
  set_by TEXT NOT NULL REFERENCES users(id),
  set_at TEXT NOT NULL
);

INSERT INTO grocery_dinners_new (day, dish, via, set_by, set_at)
SELECT day, dish, via, set_by, set_at FROM grocery_dinners;

DROP TABLE grocery_dinners;
ALTER TABLE grocery_dinners_new RENAME TO grocery_dinners;

COMMIT;

PRAGMA foreign_keys = ON;
