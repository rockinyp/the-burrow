import { useEffect, useState } from 'react';
import { api, isRefusal, type Person, type SchoolCell, type SchoolItem, type SchoolSheet } from '../api.ts';
import { Masthead } from '../ui.tsx';

/**
 * THE SCHOOL SHEETS — the portal screen.
 *
 * The signed-in student sees their own week: subject rows with their
 * check-off cells, and the Thursday ring. A parent picks any student from
 * the family list (the login-free panel's people, names only). Cells check
 * and uncheck with one tap; the ring follows.
 */

function whenLabel(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export function School({ me }: { me: Person }) {
  const isAdmin = me.role === 'admin';
  const [student, setStudent] = useState<string>(me.id);
  const [sheet, setSheet] = useState<SchoolSheet | null>(null);
  const [people, setPeople] = useState<{ id: string; name: string }[]>([]);
  const [pending, setPending] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!isAdmin) return;
    // The family's names, read from the login-free panel block (names only).
    fetch('/api/panel')
      .then((res) => res.json() as Promise<{ blocks?: { pensieve?: { people?: { id: string; name: string }[] } } }>)
      .then((panel) => {
        const list = panel.blocks?.pensieve?.people ?? [];
        setPeople(list.map((person) => ({ id: person.id, name: person.name })));
      })
      .catch(() => setPeople([]));
  }, [isAdmin]);

  function load(who: string): void {
    setStudent(who);
    api.schoolSheet(who)
      .then((next) => {
        setSheet(next.sheet);
        setNotice(null);
      })
      .catch((error: unknown) => setNotice(isRefusal(error) ? 'The school desk did not answer.' : String((error as Error).message ?? '')));
  }

  useEffect(() => load(me.id), [me.id]);

  function toggle(cell: SchoolCell): void {
    if (pending !== null) return;
    setPending(cell.id);
    setNotice(null);
    const call = cell.done ? api.schoolUncheck(cell.id) : api.schoolCheck(cell.id);
    call
      .then(() => load(student))
      .catch((error: unknown) => setNotice(String((error as Error).message ?? 'The cell did not answer.')))
      .finally(() => setPending(null));
  }

  const ring = sheet && sheet.cells_total > 0
    ? Math.round((100 * sheet.cells_done) / sheet.cells_total)
    : 0;

  return (
    <main className="school">
      <Masthead title="The School Sheets" sub="each subject and its boxes — all due Thursday night" />
      <div className="school-stack">
        {notice ? <p className="school-notice" role="status">{notice}</p> : null}

        {isAdmin && people.length > 0 ? (
          <div className="school-picker">
            {people.map((person) => (
              <button
                key={person.id}
                type="button"
                className={`school-person${person.id === student ? ' is-here' : ''}`}
                onClick={() => load(person.id)}
              >
                {person.name}
              </button>
            ))}
          </div>
        ) : null}

        {sheet ? (
          <section className="school-sheet card">
            <div className="school-head">
              <h2>{sheet.student.name} — Week of {sheet.week_of}</h2>
              <div
                className="school-ring"
                style={{ ['--pct' as string]: `${ring}%` }}
                aria-label={`${ring}% of this week's boxes are checked`}
              >
                <span>{ring}%</span>
              </div>
            </div>
            <p className="school-due">
              All due <strong>{whenLabel(sheet.due_day)}</strong> · Dad checks before Shabbat dinner
            </p>
            <ul className="school-items">
              {sheet.items.map((item: SchoolItem) => (
                <li className="school-item" key={item.id}>
                  <p className="school-subject">{item.subject}</p>
                  <div className="school-cells">
                    {item.cells.map((cell) => (
                      <button
                        key={cell.id}
                        type="button"
                        className={`school-cell${cell.done ? ' is-done' : ''}`}
                        data-cell={cell.id}
                        disabled={pending !== null}
                        onClick={() => toggle(cell)}
                      >
                        {cell.label}
                      </button>
                    ))}
                  </div>
                </li>
              ))}
            </ul>
          </section>
        ) : (
          <p className="school-empty">
            No sheet for this week{isAdmin ? ' — build one from the week\'s workbook' : ' yet. A parent makes it.'}.
          </p>
        )}
      </div>
    </main>
  );
}