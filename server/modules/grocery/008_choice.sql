-- Bob's held question, kept on the wall (Tim, 2026-12-06): when his Kroger
-- lane can't match a remembered item, it posts the candidates here so the
-- Groceries page shows each product — picture, brand, size, price — until the
-- ask is answered (the successful add clears it) or someone dismisses it.
-- One row, id 'choice'.

CREATE TABLE IF NOT EXISTS grocery_choice (
  id          TEXT PRIMARY KEY CHECK (id = 'choice'),
  name        TEXT NOT NULL,
  candidates  TEXT NOT NULL,
  at          TEXT NOT NULL
);
