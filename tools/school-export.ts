// Export one week's school sheets as JSON (for the Friday per-kid PDF archive).
// Usage (inside the container): bun tools/school-export.ts <week_of YYYY-MM-DD> [out.json]
import { Database } from "bun:sqlite";

const week = process.argv[2];
if (!week || !/^\d{4}-\d{2}-\d{2}$/.test(week)) {
  console.error("usage: bun tools/school-export.ts <YYYY-MM-DD> [out.json]");
  process.exit(2);
}
const outPath = process.argv[3];

const db = new Database("/app/var/burrow.sqlite", { readonly: true });

const sheets = db
  .query(
    `SELECT ss.id, ss.week_of, ss.grade_label, u.name
     FROM school_sheets ss JOIN users u ON u.id = ss.student_id
     WHERE ss.week_of = ? ORDER BY u.name`,
  )
  .all(week as string) as any[];

const kids = sheets.map((s) => {
  const items = db
    .query(
      `SELECT i.*
     FROM school_items i WHERE i.sheet_id = ? ORDER BY i.seq`,
    )
    .all(s.id) as any[];
  return {
    name: s.name,
    grade_label: s.grade_label,
    week_of: s.week_of,
    items: items.map((i) => ({
      seq: i.seq,
      subject: i.subject,
      goal: i.goal,
      this_week: i.this_week,
      dad_checked: i.dad_at != null,
      dad_at: i.dad_at,
      dad_by: i.dad_by,
      cells: (db
        .query(
          `SELECT slot, label, done_at, done_by FROM school_cells
           WHERE item_id = ? ORDER BY slot`,
        )
        .all(i.id) as any[]).map((c) => ({
        slot: c.slot,
        label: c.label,
        done: c.done_at != null,
        done_at: c.done_at,
        done_by: c.done_by,
      })),
    })),
  };
});

const json = JSON.stringify({ week_of: week, generated_at: new Date().toISOString(), kids }, null, 2);
if (outPath) await Bun.write(outPath, json);
else console.log(json);
db.close();