-- The School Sheets: the weekly assignment sheets, on the wall and phones.
--
-- Shared content, per-person state (the module contract): sheets and items
-- are the family's shared content; who checked a cell is the per-person state.
-- A sheet is one student's week. Items are the paper's subject rows; cells
-- are the paper's numbered boxes, carried verbatim ('6.1', '13A', '7-3', 'C',
-- 'H', 'T'...) because the labels ARE the assignment. Goals and this-week
-- text ride along in the data for the parent's planning; the wall displays
-- subjects and cells only.

CREATE TABLE school_sheets (
  id TEXT PRIMARY KEY,
  student_id TEXT NOT NULL REFERENCES users(id),
  -- The Monday (YYYY-MM-DD, BURROW_TZ) the week starts; one sheet per student
  -- per week.
  week_of TEXT NOT NULL,
  grade_label TEXT,
  created_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(student_id, week_of)
);

CREATE TABLE school_items (
  id TEXT PRIMARY KEY,
  sheet_id TEXT NOT NULL REFERENCES school_sheets(id) ON DELETE CASCADE,
  seq INTEGER NOT NULL,
  subject TEXT NOT NULL,
  goal TEXT,
  this_week TEXT
);

CREATE TABLE school_cells (
  id TEXT PRIMARY KEY,
  item_id TEXT NOT NULL REFERENCES school_items(id) ON DELETE CASCADE,
  slot INTEGER NOT NULL,
  label TEXT NOT NULL,
  done_at TEXT,
  done_by TEXT REFERENCES users(id)
);

CREATE INDEX school_items_sheet ON school_items(sheet_id, seq);
CREATE INDEX school_cells_item ON school_cells(item_id, slot);