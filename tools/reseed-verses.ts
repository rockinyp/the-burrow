/**
 * Re-seed the Family Verses deck from data/family-verses.md — verses only.
 * The deck's verse notes are replaced; every other deck, note and table is
 * untouched. Run inside the container: bun tools/reseed-verses.ts
 */
import { openDb } from '../server/db.ts';
import { seedContent } from '../server/seed.ts';

const db = openDb();

const deck = db
  .query<{ id: string }, []>("SELECT id FROM decks WHERE slug = 'family-verses'")
  .get();
if (deck) {
  db.query("DELETE FROM notes WHERE deck_id = ? AND kind = 'verse'").run(deck.id);
  console.log(`cleared verse notes from deck ${deck.id}`);
}

const { verses } = seedContent(db);
console.log(`seeded verses: ${verses}`);

const after = db
  .query<{ n: number }, []>("SELECT COUNT(*) AS n FROM notes WHERE kind = 'verse'")
  .get()!.n;
console.log(`verse notes now: ${after}`);