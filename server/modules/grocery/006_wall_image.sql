-- The product's own picture (Tim, 2026-12-06): Bob's lane hands the wall the
-- Kroger product image URL so the list row shows what to look for in the
-- app. NULL when Kroger serves none.

ALTER TABLE grocery_items ADD COLUMN image TEXT;