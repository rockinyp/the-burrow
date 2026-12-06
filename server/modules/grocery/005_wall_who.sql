-- The wall's own word for who asked (Tim, 2026-12-05): the panel's login-free
-- lane hears names that are no user row — "Bob (voice)", "Dana" — and
-- `added_by` is a foreign key to users, so the name lives in its own column.
-- NULL keeps the wall's old rows honest: it says "someone".

ALTER TABLE grocery_items ADD COLUMN who TEXT;