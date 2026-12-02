// The Thankful Jar: the drop, the week, the reveal, and the archive.
import { afterEach, describe, expect, test } from 'bun:test';
import { setSystemTime } from 'bun:test';
import { createApp } from '../server/app.ts';
import { seedUsers, userId } from '../server/seed.ts';
import { COOKIE } from '../server/auth.ts';
import { sha256 } from '../server/lib/ids.ts';
import { weekKeyOf } from '../server/modules/thanks/thanks.ts';

afterEach(() => setSystemTime());

/** Wednesday, December 2 2026: the week's Friday is 2026-12-04. */
const WEDNESDAY = new Date('2026-12-02T12:00:00.000Z');

type House = ReturnType<typeof house>;
function house(at: Date = WEDNESDAY) {
  setSystemTime(at);
  const app = createApp(':memory:');
  seedUsers(app.db);
  const session = (name: string) => {
    const raw = crypto.randomUUID();
    app.db.query(
      "INSERT INTO sessions(id,user_id,created_at,expires_at) VALUES (?,?,?,'2099-01-01')",
    ).run(sha256(raw), userId(name), new Date().toISOString());
    return `${COOKIE}=${raw}`;
  };
  const call = (name: string, path: string, method = 'GET', body?: unknown) =>
    app.fetch(
      new Request(`http://burrow.local${path}`, {
        method,
        headers: { host: 'burrow.local', 'content-type': 'application/json', cookie: session(name) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    );
  const anonymous = (path: string) => app.fetch(new Request(`http://burrow.local${path}`, { headers: { host: 'burrow.local' } }));
  return { app, call, anonymous };
}

type Jar = { jar: { week: string; review_day: boolean; notes: { id: string; body: string; author: string; mine: boolean }[]; count: number } };

describe('the thankful jar', () => {
  test('a week key is the coming Friday, or today when it is Friday', () => {
    expect(weekKeyOf(new Date('2026-12-02T12:00:00.000Z'))).toBe('2026-12-04'); // Wednesday
    expect(weekKeyOf(new Date('2026-12-04T12:00:00.000Z'))).toBe('2026-12-04'); // Friday itself
    expect(weekKeyOf(new Date('2026-12-05T12:00:00.000Z'))).toBe('2026-12-11'); // Saturday rolls to next week
    expect(weekKeyOf(new Date('2026-11-01T12:00:00.000Z'))).toBe('2026-11-06'); // Sunday
  });

  test('a signed-in member drops a note and the jar counts it', async () => {
    const h = house();
    const res = await h.call('Maya', '/api/m/thanks/notes', 'POST', { note: '  a warm house on a cold night  ' });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { note: { body: string; author: string; mine: boolean } };
    expect(body.note.body).toBe('a warm house on a cold night'); // trimmed, single-spaced
    expect(body.note.mine).toBe(true);

    const jar = (await (await h.call('Sam', '/api/m/thanks/jar')).json()) as Jar;
    expect(jar.jar.count).toBe(1);
    expect(jar.jar.week).toBe('2026-12-04');
    expect(jar.jar.review_day).toBe(false);
    expect(jar.jar.notes[0]!.author).toBe('Maya');
    expect(jar.jar.notes[0]!.mine).toBe(false); // Sam sees Maya's note as not his
  });

  test('an unsigned caller is refused, an empty note is refused, a long note is refused', async () => {
    const h = house();
    expect((await h.anonymous('/api/m/thanks/jar')).status).toBe(401);
    expect((await h.call('Sam', '/api/m/thanks/notes', 'POST', { note: '   ' })).status).toBe(400);
    expect((await h.call('Sam', '/api/m/thanks/notes', 'POST', { note: 'x'.repeat(301) })).status).toBe(400);
    const jar = (await (await h.call('Sam', '/api/m/thanks/jar')).json()) as Jar;
    expect(jar.jar.count).toBe(0);
  });

  test('the author takes a note back; nobody else can', async () => {
    const h = house();
    const added = (await (await h.call('Sam', '/api/m/thanks/notes', 'POST', { note: 'the rain on the roof' })).json()) as { note: { id: string } };
    expect((await h.call('Maya', `/api/m/thanks/notes/${added.note.id}`, 'DELETE')).status).toBe(403);
    expect((await h.call('Sam', `/api/m/thanks/notes/${added.note.id}`, 'DELETE')).status).toBe(200);
    const jar = (await (await h.call('Sam', '/api/m/thanks/jar')).json()) as Jar;
    expect(jar.jar.count).toBe(0);
  });

  test('the reveal is a parent\'s act, and a revealed note stays', async () => {
    const h = house();
    await h.call('Sam', '/api/m/thanks/notes', 'POST', { note: 'Friday candles' });
    // A child cannot reveal the week.
    expect((await h.call('Maya', '/api/m/thanks/reveal', 'POST', { week: '2026-12-04' })).status).toBe(403);
    // The parent reveals it.
    const revealed = await h.call('Sam', '/api/m/thanks/reveal', 'POST', { week: '2026-12-04' });
    expect(revealed.status).toBe(200);
    expect(((await revealed.json()) as { revealed: number }).revealed).toBe(1);
    // A revealed note is history: it stays.
    const jar = (await (await h.call('Sam', '/api/m/thanks/jar')).json()) as Jar;
    const id = jar.jar.notes[0]!.id;
    expect((await h.call('Sam', `/api/m/thanks/notes/${id}`, 'DELETE')).status).toBe(400);
    // The current week is not in the history even once revealed — history is
    // the weeks BEFORE this one. A note dropped last week is.
    h.app.db.query(
      "INSERT INTO thanks_notes (id, author_id, body, created_at, week_key, revealed_at) VALUES ('old-note', ?, 'last week', '2026-11-25T12:00:00.000Z', '2026-11-27', '2026-11-27T23:00:00.000Z')",
    ).run(userId('Maya'));
    const history = (await (await h.call('Sam', '/api/m/thanks/history')).json()) as { weeks: { week: string; revealed_at: string | null }[] };
    expect(history.weeks.map((week) => week.week)).toEqual(['2026-11-27']);
    expect(history.weeks[0]!.revealed_at).not.toBeNull();
  });

  test('on Friday the jar says read these tonight', async () => {
    const h = house(new Date('2026-12-04T18:00:00.000Z')); // Friday evening
    const jar = (await (await h.call('Sam', '/api/m/thanks/jar')).json()) as Jar;
    expect(jar.jar.review_day).toBe(true);
  });
});
