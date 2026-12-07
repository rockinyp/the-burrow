import { useEffect, useState } from 'react';
import { api, isRefusal, type Person, type SchoolCell, type SchoolItem, type SchoolSheet } from '../api.ts';
import { Masthead } from '../ui.tsx';

/**
 * THE SCHOOL SHEETS — the portal screen.
 *
 * The signed-in student sees their own week: subject rows with their
 * check-off cells, and the Thursday ring. A parent picks a student by their
 * face — only the kids who have a sheet this week (Tim, 2026-12-07) — read
 * member-scoped so the screen works on the public host too. Cells check and
 * uncheck with one tap; the ring follows. A parent also marks each subject
 * "checked by Dad" from here on Fridays, and the PDF archive carries it.
 */

function whenLabel(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

type Kid = { id: string; name: string; face: string };

export function School({ me }: { me: Person }) {
  const isAdmin = me.role === 'admin';
  const [student, setStudent] = useState<string>(me.id);
  const [sheet, setSheet] = useState<SchoolSheet | null>(null);
  const [kids, setKids] = useState<Kid[]>([]);
  const [brokenFaces, setBrokenFaces] = useState<Set<string>>(new Set());
  const [pending, setPending] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  function load(who: string): void {
    setStudent(who);
    api.schoolSheet(who)
      .then((next) => {
        setSheet(next.sheet);
        setNotice(null);
      })
      .catch((error: unknown) => setNotice(isRefusal(error) ? 'The school desk did not answer.' : String((error as Error).message ?? '')));
  }

  useEffect(() => {
    if (!isAdmin) {
      load(me.id);
      return;
    }
    // The family's faces, member-scoped (works on the public host too — the
    // login-free panel read 404s there by design), whittled to the kids who
    // have a sheet this week.
    let alive = true;
    api.pensievePeople()
      .then(async (result) => {
        const family = result.people
          .filter((person) => person.userId !== null)
          .map((person) => ({ id: person.userId!, name: person.name, face: person.face }));
        const withSheets = await Promise.all(
          family.map(async (person) => {
            try {
              const next = await api.schoolSheet(person.id);
              return next.sheet ? person : null;
            } catch {
              return null;
            }
          }),
        );
        if (!alive) return;
        const roster = withSheets.filter((person): person is Kid => person !== null);
        setKids(roster);
        // land on the first kid with a sheet when the viewer has none of their own
        api.schoolSheet(me.id).then((mine) => {
          if (alive && !mine.sheet && roster.length > 0) load(roster[0]!.id);
        }).catch(() => {});
      })
      .catch(() => setKids([]));
    return () => { alive = false; };
  }, [isAdmin, me.id]);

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

  /** Dad's Friday review: a parent checks a whole subject; the PDF archive carries it. */
  function dadToggle(item: SchoolItem): void {
    if (pending !== null) return;
    setPending(item.id);
    setNotice(null);
    (item.dad_checked ? api.schoolDadUncheck(item.id) : api.schoolDadCheck(item.id))
      .then(() => load(student))
      .catch((error: unknown) => setNotice(String((error as Error).message ?? 'The subject did not answer.')))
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

        {isAdmin && kids.length > 0 ? (
          <div className="school-picker" aria-label="This week's school sheets">
            {kids.map((kid) => (
              <button
                key={kid.id}
                type="button"
                title={kid.name}
                aria-label={`${kid.name}'s school sheet`}
                className={`school-person${kid.id === student ? ' is-here' : ''}`}
                onClick={() => load(kid.id)}
              >
                {kid.face && !brokenFaces.has(kid.id) ? (
                  <img
                    className="school-face"
                    src={kid.face}
                    alt=""
                    onError={() => setBrokenFaces((current) => new Set(current).add(kid.id))}
                  />
                ) : (
                  <span className="school-face school-face-letter" aria-hidden="true">
                    {kid.name.slice(0, 1)}
                  </span>
                )}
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
                  <div className="school-subject-row">
                    <p className="school-subject">{item.subject}</p>
                    {isAdmin ? (
                      <button
                        type="button"
                        className={`school-dad${item.dad_checked ? ' is-checked' : ''}`}
                        disabled={pending !== null}
                        onClick={() => dadToggle(item)}
                      >
                        {item.dad_checked ? '\u2713 checked by Dad' : 'checked by Dad'}
                      </button>
                    ) : null}
                  </div>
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
