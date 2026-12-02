import { useEffect, useState } from 'react';
import { api, isRefusal, type Person, type ThanksHistoryWeek, type ThanksJar, type ThanksNote } from '../api.ts';
import { Masthead } from '../ui.tsx';

/**
 * THE THANKFUL JAR — the portal screen.
 *
 * This week's notes, a box to drop a new one, the parents' reveal for the
 * Shabbat meal, and the weeks before. Nothing here writes history: a revealed
 * note is the family's memory, and the screen shows it, it does not edit it.
 */

function noteWhen(iso: string): string {
  const at = new Date(iso);
  return at.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
}

export function Thanks({ me }: { me: Person }) {
  const [jar, setJar] = useState<ThanksJar | null>(null);
  const [weeks, setWeeks] = useState<ThanksHistoryWeek[] | null>(null);
  const [showHistory, setShowHistory] = useState(false);
  const [draft, setDraft] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  function load(): void {
    api.thanks()
      .then((next) => setJar(next.jar))
      .catch((error: unknown) => setNotice(isRefusal(error) ? 'The jar is not answering.' : String((error as Error).message ?? 'The jar is not answering.')));
  }

  useEffect(load, []);

  function loadHistory(): void {
    api.thanksHistory()
      .then((next) => setWeeks(next.weeks))
      .catch(() => setWeeks([]));
  }

  function drop(): void {
    const note = draft.trim();
    if (note === '' || pending) return;
    setPending(true);
    setNotice(null);
    api.thanksAdd(note)
      .then((next) => {
        setJar(next.jar);
        setDraft('');
        setNotice('In the jar. 🫙');
      })
      .catch((error: unknown) => setNotice(String((error as Error).message ?? 'The jar refused the note.')))
      .finally(() => setPending(false));
  }

  function takeBack(note: ThanksNote): void {
    api.thanksRemove(note.id)
      .then((next) => setJar(next.jar))
      .catch((error: unknown) => setNotice(String((error as Error).message ?? 'The note stays.')));
  }

  function reveal(): void {
    if (!jar) return;
    api.thanksReveal(jar.week)
      .then((next) => {
        setJar(next.jar);
        setNotice(`The week of ${jar.week} is read and kept. ${next.revealed} notes archived.`);
      })
      .catch((error: unknown) => setNotice(String((error as Error).message ?? 'The jar did not reveal.')));
  }

  return (
    <main className="thanks">
      <Masthead title="The Thankful Jar" sub="drop a note all week — read them together at the Shabbat meal" />
      <div className="thanks-stack">
        {notice ? <p className="thanks-notice" role="status">{notice}</p> : null}

        <div className="card thanks-drop">
          <label htmlFor="thanks-note" className="thanks-label">
            What are you thankful for?
          </label>
          <textarea
            id="thanks-note"
            className="thanks-input"
            value={draft}
            maxLength={300}
            rows={2}
            placeholder="I'm thankful for…"
            onChange={(event) => setDraft(event.target.value)}
          />
          <button className="thanks-add" type="button" disabled={pending || draft.trim() === ''} onClick={drop}>
            {pending ? 'Dropping…' : 'Drop it in'}
          </button>
        </div>

        <section className="thanks-week">
          <h2>
            This week <span className="thanks-count">{jar ? `${jar.count} in the jar` : '…'}</span>
          </h2>
          {jar?.review_day ? (
            <p className="thanks-review-day">It's Friday — read these together tonight.</p>
          ) : null}
          {jar && jar.notes.length > 0 ? (
            <ul className="thanks-notes">
              {jar.notes.map((note) => (
                <li className="card thanks-note" key={note.id}>
                  <p className="thanks-body">{note.body}</p>
                  <p className="thanks-meta">
                    {note.author} · {noteWhen(note.created_at)}
                    {note.mine ? (
                      <button className="thanks-take" type="button" onClick={() => takeBack(note)}>
                        take back
                      </button>
                    ) : null}
                  </p>
                </li>
              ))}
            </ul>
          ) : (
            <p className="thanks-empty">The jar is empty this week — be the first to drop a note.</p>
          )}
          {me.role === 'admin' && jar && jar.notes.length > 0 ? (
            <button className="thanks-reveal" type="button" onClick={reveal}>
              We read them — archive this week
            </button>
          ) : null}
        </section>

        <section className="thanks-history">
          <button
            className="thanks-history-toggle"
            type="button"
            onClick={() => {
              setShowHistory(!showHistory);
              if (!showHistory && weeks === null) loadHistory();
            }}
          >
            {showHistory ? 'Hide' : 'Show'} past weeks
          </button>
          {showHistory && weeks !== null ? (
            weeks.length === 0 ? (
              <p className="thanks-empty">No weeks kept yet.</p>
            ) : (
              weeks.map((week) => (
                <div className="thanks-past-week" key={week.week}>
                  <h3>Week of {week.week} {week.revealed_at ? '· read' : '· never read'}</h3>
                  <ul className="thanks-notes">
                    {week.notes.map((note) => (
                      <li className="card thanks-note" key={note.id}>
                        <p className="thanks-body">{note.body}</p>
                        <p className="thanks-meta">{note.author} · {noteWhen(note.created_at)}</p>
                      </li>
                    ))}
                  </ul>
                </div>
              ))
            )
          ) : null}
        </section>
      </div>
    </main>
  );
}
