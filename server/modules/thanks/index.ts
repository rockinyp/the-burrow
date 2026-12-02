/**
 * THE THANKFUL JAR — a module.
 *
 * Notes of gratitude dropped all week, read together at the Friday Shabbat
 * meal, archived forever (`thanks.ts` holds the whole design). This file is
 * only the registry object: the schema, the routes, the home widget, the wall
 * block, and the export, each in the house's own shape.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { DB } from '../../db.ts';
import type { BurrowModule, ExportFile, RestorePeople } from '../../module.ts';
import type { TextNormalization } from '../../lib/text.ts';
import { exportThanks, jarView, restoreThanks, THANKS_ROUTES, thanksPanelApi, weekKeyOf } from './thanks.ts';

export { jarView, weekKeyOf } from './thanks.ts';

export const thanks: BurrowModule = {
  id: 'thanks',
  title: 'The Thankful Jar',
  nav: { label: 'Thankful Jar', glyph: '✦', href: '/thanks', order: 46 },

  migrations: [
    {
      name: 'thanks/001_notes.sql',
      sql: readFileSync(join(import.meta.dir, '001_notes.sql'), 'utf8'),
    },
  ],

  routes: THANKS_ROUTES,

  /** The personal home screen: the jar's count and its Friday, one glance. */
  widget: (ctx) => {
    const jar = jarView(ctx.db, ctx.userId, ctx.today);
    return { count: jar.count, week: jar.week, review_day: jar.review_day };
  },

  /** The ambient wall panel: the jar as the kitchen reads it. */
  panel: (ctx) => jarView(ctx.db, null, ctx.today),

  panelApi: thanksPanelApi,

  exportContent: (db: DB, text?: TextNormalization): ExportFile[] => exportThanks(db),

  restore: (db: DB, files: readonly ExportFile[], people: RestorePeople, text: TextNormalization): void =>
    restoreThanks(db, files),
};
