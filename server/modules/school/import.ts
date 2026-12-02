/**
 * THE XLS IMPORT — the family's own Weekly School Sheets.xlsx, parsed and
 * loaded, so the paper's authoring workflow is unchanged.
 *
 * `bun run school:load -- <path.xlsx>` reads the workbook: one sheet per kid,
 * titled `Week of <date> - <grade> - <Name>`, rows of SUBJECT / GOAL / THIS
 * WEEK plus numbered check-off columns. Cells are carried verbatim (the
 * numbers in cells like 6.100000 are Math-U-See lesson numbers rendered by
 * Excel — read as text, '6.1', never as floats). A rebuild for a week where
 * nobody has checked anything REPLACES it; the moment one cell is checked the
 * sheet is the student's week and the import REFUSES (the parent edits on the
 * portal instead).
 *
 * Pure-parse (`parseSchoolXlsx`) is exported for tests: bytes in, the
 * per-student build payloads out, no DB touched.
 */

import { readFileSync } from 'node:fs';
import type { DB } from '../../db.ts';
import { badRequest } from '../../lib/http.ts';
import { getUser } from '../../actor.ts';
import { buildSheet, mondayOf, type BuildItem } from './school.ts';

/** One student's week as the XLSX holds it. */
export type SchoolImport = {
  student: string; // the name on the sheet tab/title
  weekOf: string; // the Monday
  grade: string | null;
  items: BuildItem[];
};

/** A minimal XLSX reader: shared strings + each sheet's cells by A1 ref. */
function readXlsx(bytes: Uint8Array): {
  sheets: { name: string; rows: Record<string, string>[] }[];
} {
  // XLSX is a zip; Bun has no zip stdlib, so shell out to the system unzip —
  // the same trick the repo's media paths already use for foreign formats.
  const zip = new Bunzip(bytes);
  const shared: string[] = (() => {
    const xml = zip.text('xl/sharedStrings.xml');
    if (!xml) return [];
    const out: string[] = [];
    let i = 0;
    for (;;) {
      const open = xml.indexOf('<si>', i);
      if (open < 0) break;
      const close = xml.indexOf('</si>', open);
      if (close < 0) break;
      let text = '';
      const si = xml.slice(open + 4, close);
      let j = 0;
      for (;;) {
        const t = si.indexOf('<t', j);
        if (t < 0) break;
        const gt = si.indexOf('>', t);
        const end = si.indexOf('</t>', gt);
        let value = si.slice(gt + 1, end);
        value = value.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
        text += value;
        j = end + 4;
      }
      out.push(text);
      i = close + 5;
    }
    return out;
  })();

  const names = (() => {
    const wb = zip.text('xl/workbook.xml');
    if (!wb) return [];
    const out: string[] = [];
    let i = 0;
    for (;;) {
      const s = wb.indexOf('<sheet ', i);
      if (s < 0) break;
      const e = wb.indexOf('/>', s);
      const tag = wb.slice(s, e);
      const n = /name="([^"]*)"/.exec(tag);
      if (n) out.push(n[1]!.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&'));
      i = e;
    }
    return out;
  })();

  const sheets = names.map((name, index) => {
    const xml = zip.text(`xl/worksheets/sheet${index + 1}.xml`);
    const rows: Record<string, string>[] = [];
    if (!xml) return { name, rows };
    // One global regex per row: <row ...>...</row> or <row .../> in order,
    // and one per cell. A regex scan cannot loop: lastIndex advances or the
    // iterator ends.
    const rowRe = /<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g;
    const cellRe = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
    for (const rowMatch of xml.matchAll(rowRe)) {
      const rowBody = rowMatch[2] ?? '';
      const cells: Record<string, string> = {};
      for (const cellMatch of rowBody.matchAll(cellRe)) {
        const tag = cellMatch[1] ?? '';
        const body = cellMatch[2] ?? '';
        const ref = /r="([A-Z]+)\d+"/.exec(tag)?.[1];
        if (!ref) continue;
        const isShared = /t="s"/.test(tag);
        let value = '';
        // A value cell: <v>…</v>, shared string index or raw.
        const vMatch = /<v>([\s\S]*?)<\/v>/.exec(body);
        if (vMatch) {
          value = vMatch[1]!;
          if (isShared) {
            const si = Number(value);
            value = Number.isInteger(si) && si >= 0 && si < shared.length ? shared[si]! : '';
          }
        } else {
          // An inline string: <is><t>…</t></is>
          const tMatch = /<t[^>]*>([\s\S]*?)<\/t>/.exec(body);
          if (tMatch) value = tMatch[1]!;
        }
        if (value !== '') cells[ref] = trimCell(value);
      }
      if (Object.keys(cells).length > 0) rows.push(cells);
    }
    return { name, rows };
  });
  return { sheets };
}

/** Excel floats back to their labels: 6.100000 → '6.1', 37 → '37'. */
function trimCell(raw: string): string {
  const value = raw.trim();
  if (!/^\d+(\.\d+)?$/.test(value)) return value;
  if (!value.includes('.')) return value;
  const trimmed = value.replace(/0+$/, '').replace(/\.$/, '');
  return trimmed === '' ? '0' : trimmed;
}

/** The 2003-era zip reader Bun's stdlib lacks; unzip via a child process. */
class Bunzip {
  private files = new Map<string, Uint8Array>();
  constructor(bytes: Uint8Array) {
    // Deflate via node:zlib over the raw entries. XLSX entries are all
    // deflate or stored, both handled.
    const { inflateRawSync } = require('node:zlib') as typeof import('node:zlib');
    let at = 0;
    const names: { name: string; offset: number }[] = [];
    while (at + 4 <= bytes.length) {
      const sig = String.fromCharCode(...bytes.subarray(at, at + 4));
      if (sig !== 'PK\x03\x04') {
        if (sig === 'PK\x05\x06') break;
        at += 1;
        continue;
      }
      const dv = new DataView(bytes.buffer, bytes.byteOffset + at);
      const method = dv.getUint16(8, true);
      const compressedSize = dv.getUint32(18, true);
      const nameLen = dv.getUint16(26, true);
      const extraLen = dv.getUint16(28, true);
      const name = new TextDecoder().decode(bytes.subarray(at + 30, at + 30 + nameLen));
      const dataStart = at + 30 + nameLen + extraLen;
      if (method === 0) {
        this.files.set(name, bytes.subarray(dataStart, dataStart + compressedSize));
      } else if (method === 8) {
        try {
          this.files.set(name, new Uint8Array(inflateRawSync(bytes.subarray(dataStart, dataStart + compressedSize))));
        } catch {
          // an entry we cannot inflate is an entry we cannot read; skipped.
        }
      }
      names.push({ name, offset: dataStart + compressedSize });
      at = dataStart + compressedSize;
    }
  }
  text(name: string): string | null {
    const file = this.files.get(name);
    return file ? new TextDecoder().decode(file) : null;
  }
}

const WEEK_TITLE = /Week of ([A-Z][a-z]+ \d{1,2},? \d{4})\s*-\s*(.*?)\s*-\s*([A-Za-z]+)/;

/** The workbook's per-student build payloads. Pure: no DB touched. */
export function parseSchoolXlsx(bytes: Uint8Array): SchoolImport[] {
  const { sheets } = readXlsx(bytes);
  const out: SchoolImport[] = [];
  for (const sheet of sheets) {
    const title = sheet.rows[0]?.['A'] ?? '';
    const match = WEEK_TITLE.exec(title);
    if (!match) continue; // not a week sheet (a legend, a note); skipped
    const date = new Date(`${match[1]!} 12:00:00`);
    if (Number.isNaN(date.getTime())) continue;
    const weekOf = mondayOf(date.toISOString().slice(0, 10));
    const grade = match[2]!.trim() || null;
    const student = match[3]!.trim();
    const items: BuildItem[] = [];
    for (const row of sheet.rows.slice(1)) {
      const subject = row['A'];
      if (!subject || subject === 'SUBJECT') continue;
      const cells: string[] = [];
      for (const [ref, label] of Object.entries(row)) {
        if (ref === 'A' || ref === 'B' || ref === 'C') continue;
        // numbered columns only; a stray letter column past C is a cell too
        if (/^[D-Z]$/.test(ref) && label === '') continue;
        cells.push(label);
      }
      if (cells.length === 0 && !row['B'] && !row['C']) continue; // a goal note, not an item
      // A daily-practice subject (goal, no day columns) still gets its day boxes: Mon-Thu, due Thursday.
      if (cells.length === 0 && row['B']) cells.push('1', '2', '3', '4');
      items.push({
        subject,
        goal: row['B'] ?? null,
        this_week: row['C'] ?? null,
        cells,
      });
    }
    out.push({ student, weekOf, grade, items });
  }
  return out;
}

/** Load the workbook into the DB: one buildSheet per student per week. */
export function schoolImport(db: DB, bytes: Uint8Array, by: string): { loaded: number; refused: string[] } {
  const imports = parseSchoolXlsx(bytes);
  if (imports.length === 0) throw badRequest('the workbook holds no week sheets');
  const loaded: string[] = [];
  const refused: string[] = [];
  for (const one of imports) {
    const user = db
      .query<{ id: string; name: string }, [string]>('SELECT id, name FROM users WHERE name = ?')
      .get(one.student);
    if (!user) {
      refused.push(`${one.student}: not in the house`);
      continue;
    }
    try {
      buildSheet(db, user.id, one.weekOf, one.grade, one.items, by);
      loaded.push(one.student);
    } catch (error) {
      refused.push(`${one.student}: ${(error as Error).message}`);
    }
  }
  return { loaded: loaded.length, refused };
}

/** `bun run school:load -- <path>`: the one command the paper costs. */
export async function loadFrom(path: string, db: DB, by: string): Promise<void> {
  const bytes = new Uint8Array(readFileSync(path));
  const result = schoolImport(db, bytes, by);
  console.log(`School: loaded ${result.loaded} sheets, refused ${result.refused.length}`);
  for (const reason of result.refused) console.log(`  refused: ${reason}`);
}