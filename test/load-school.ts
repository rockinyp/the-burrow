// One-shot: load the family's real Weekly School Sheets.xlsx into the live DB.
// Run inside the container with the real family config.
import { readFileSync } from 'node:fs';
import { createApp } from '../server/app.ts';
import type { User } from '../server/auth.ts';
import { parseSchoolXlsx } from '../server/modules/school/import.ts';
import type { BuildItem } from '../server/modules/school/school.ts';
import { buildSheet } from '../server/modules/school/school.ts';

const XLSX = process.argv[2];
const WHO = process.argv[3];

if (!XLSX || !WHO) {
  console.error('usage: bun test/load-school.ts <path.xlsx> <username of the parent>');
  process.exit(1);
}

const bytes = new Uint8Array(readFileSync(XLSX));
const imports = parseSchoolXlsx(bytes);
console.log(`parsed ${imports.length} week sheets from the workbook`);

const app = createApp(); // the real DB, real roster
const parent = app.db.query<User, [string]>('SELECT * FROM users WHERE username = ?').get(WHO) ?? null;
if (!parent) {
  console.error(`no user ${WHO}`);
  process.exit(1);
}

let loaded = 0;
const refused: string[] = [];
for (const one of imports) {
  const student = app.db
    .query<{ id: string }, [string]>('SELECT id FROM users WHERE name = ?')
    .get(one.student);
  if (!student) {
    refused.push(`${one.student}: not in the house`);
    continue;
  }
  try {
    buildSheet(app.db, student.id, one.weekOf, one.grade, one.items as BuildItem[], parent.id);
    console.log(`  loaded: ${one.student} — week of ${one.weekOf} (${one.grade ?? '?'}) ${one.items.length} subjects`);
    loaded++;
  } catch (error) {
    refused.push(`${one.student}: ${(error as Error).message}`);
  }
}
console.log(`loaded ${loaded} sheets; refused ${refused.length}`);
for (const reason of refused) console.log(`  refused: ${reason}`);