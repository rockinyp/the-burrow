-- Dad's Friday subject check-off (Tim, 2026-12-07): a parent goes through the
-- week's assignments on Friday and checks each subject they have reviewed.
-- Per-item, distinct from the student's per-cell check-offs; it rides into the
-- Friday PDF archive so the paper record shows what Dad reviewed.

ALTER TABLE school_items ADD COLUMN dad_at TEXT;
ALTER TABLE school_items ADD COLUMN dad_by TEXT REFERENCES users(id);
