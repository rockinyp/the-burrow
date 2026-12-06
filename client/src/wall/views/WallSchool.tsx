import { useCallback, useEffect, useMemo, useState } from 'react';
import type { SchoolSheet } from '../../api.ts';
import { PersonMark } from '../people/PersonMark.tsx';
import { TaskPersonMark } from '../../screens/TaskMarks.tsx';
import { NumberPad } from '../kit/NumberPad.tsx';
import { PIN_LENGTH } from '../kit/keys.ts';

/**
 * THE SCHOOL SHEETS on the wall (FAMILY door, second page) — the Tasks
 * pattern, not a grid of everything:
 *
 * 1. The roster: every student's card — face, name, and how many boxes they
 *    have LEFT this week ("3 left of 33 this week").
 * 2. A tap on a face opens that student's own PIN pad (their Tasks PIN —
 *    the same four digits, so nothing new to remember).
 * 3. The PIN opens their sheet FULL SCREEN: every subject a tall row, its
 *    check-off cells big enough for a finger at arm's length, one tap to
 *    check or uncheck, the ring and counts following live.
 */

type WallPerson = { id: string; name: string };

/** The sheet title's date, as the XLSX tab reads: "Week of December 1". */
function weekLabel(weekOf: string): string {
  const at = new Date(`${weekOf}T12:00:00Z`);
  return `Week of ${at.toLocaleDateString('en-US', { month: 'long', day: 'numeric' })}`;
}

/** The school a student still has left, in the Tasks board row shape: up to
 *  four subjects with unchecked cells, each with its next few cell labels. */
function schoolSample(sheet: SchoolSheet): { id: string; subject: string; labels: string }[] {
  const rows: { id: string; subject: string; labels: string }[] = [];
  for (const item of sheet.items ?? []) {
    const undone = item.cells.filter((cell) => !cell.done);
    if (!undone.length) continue;
    const labels = undone.slice(0, 3).map((cell) => cell.label).join(' ');
    rows.push({ id: item.id, subject: item.subject, labels: labels + (undone.length > 3 ? ' …' : '') });
    if (rows.length >= 4) return rows;
  }
  return rows;
}

export function WallSchool({
  sheets,
  people,
}: {
  sheets: readonly SchoolSheet[];
  people: readonly WallPerson[];
}) {
  const [chosen, setChosen] = useState<string | null>(null);
  const [pin, setPin] = useState('');
  const [sheet, setSheet] = useState<SchoolSheet | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const ordered = useMemo(() => people.map((person) => ({
    person,
    sheet: sheets.find((one) => one.student.id === person.id),
  })), [sheets, people]);
  const columns = ordered.length > 6 ? 4 : 3;
  const rows = Math.max(2, Math.ceil(ordered.length / columns));

  const reload = useCallback((studentId: string) => {
    fetch(`/api/panel/m/school/sheet?student=${encodeURIComponent(studentId)}`)
      .then((res) => res.json() as Promise<{ sheet: SchoolSheet | null }>)
      .then((next) => setSheet(next.sheet))
      .catch(() => setProblem('The sheet did not answer.'));
  }, []);

  // A full PIN opens the sheet; partial PINs wait.
  useEffect(() => {
    if (!chosen || pin.length < PIN_LENGTH || sheet) return;
    setBusy(true);
    fetch('/api/panel/m/school/open', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ student: chosen, pin }),
    })
      .then(async (res) => {
        const body = (await res.json()) as { sheet?: SchoolSheet | null; refused?: unknown };
        if (body && typeof body === 'object' && 'refused' in body) {
          setProblem('That PIN was not right.');
          setPin('');
          return;
        }
        if (body.sheet) {
          setSheet(body.sheet);
          setProblem(null);
        } else {
          setProblem('No sheet for this week.');
        }
      })
      .catch((error: unknown) => setProblem(String((error as Error).message)))
      .finally(() => setBusy(false));
  }, [chosen, pin, sheet]);

  // ── the roster ────────────────────────────────────────────────────────────
  if (!chosen) {
    const weekOf = sheets.find((one) => one.week_of)?.week_of;
    return (
      <div className="wall-school-roster">
        {weekOf ? <p className="wall-school-week">{weekLabel(weekOf)}</p> : null}
        <div className="wall-school-kids" data-wall-columns={columns} data-wall-rows={rows}>
          {ordered.map(({ sheet: one, person }) => {
            const name = person.name;
            if (!one) {
              return (
                <button
                  type="button"
                  key={person.id}
                  className="card wall-school-kid"
                  data-has-sheet="false"
                  aria-label={`${name}: nothing on your list today. Open your schoolwork with your PIN`}
                  onClick={() => { setChosen(person.id); setPin(''); setProblem(null); setSheet(null); }}
                >
                  <span className="wall-school-kid-head">
                    <TaskPersonMark id={person.id} name={name} size={56} />
                    <span className="wall-school-kid-name">{name}</span>
                  </span>
                  <span className="wall-school-kid-items">
                    <span className="wall-school-kid-none">Nothing on your list today.</span>
                  </span>
                  <span className="wall-school-kid-open">Tap my face to open ›</span>
                </button>
              );
            }
            const left = one.cells_total - one.cells_done;
            const sample = schoolSample(one);
            return (
              <button
                type="button"
                key={person.id}
                className="card wall-school-kid"
                data-has-sheet="true"
                aria-label={`${name}: ${left} left of ${one.cells_total} this week. Open schoolwork with your PIN`}
                onClick={() => { setChosen(one.student.id); setPin(''); setProblem(null); setSheet(null); }}
              >
                <span className="wall-school-kid-head">
                  <TaskPersonMark id={one.student.id} name={name} size={56} />
                  <span className="wall-school-kid-name">{name}</span>
                  <span className="wall-school-kid-count">
                    {one.cells_total === 0
                      ? 'no schoolwork this week'
                      : left === 0
                        ? <span className="all-done">all done this week!</span>
                        : <><b>{left} left</b><small>of {one.cells_total} this week</small></>}
                  </span>
                </span>
                <span className="wall-school-kid-items">
                  {sample.length
                    ? sample.map((row) => (
                      <span className="wall-school-kid-item" key={row.id}>
                        <span className="tasks-box" aria-hidden="true" />
                        <span className="wall-school-kid-item-subject">{row.subject}</span>
                        <small className="wall-school-kid-item-cells">{row.labels}</small>
                      </span>
                    ))
                    : <span className="wall-school-kid-none">Nothing on your list today.</span>}
                </span>
                <span className="wall-school-kid-open">Tap my face to open ›</span>
              </button>
            );
          })}
        </div>
        <p className="wall-school-hint">Tap your face, then your PIN, to open your schoolwork.</p>
      </div>
    );
  }

  const student = ordered.find(({ person }) => person.id === chosen);
  const name = student?.person.name ?? 'your';

  // ── the PIN pad ──────────────────────────────────────────────────────────
  if (!sheet) {
    return (
      <div className="wall-school-pin">
        <section className="card tasks-pin tasks-pin-card">
          <span className="tasks-pin-glyph" aria-hidden="true"><TaskPersonMark id={chosen ?? ''} name={name} size={96} /></span>
          <NumberPad
            value={pin}
            onChange={(next) => { setPin(next); setProblem(null); }}
            disabled={busy}
            heading={`${name}, your PIN`}
            note={<span role={problem ? 'alert' : 'status'}>{busy ? 'Opening…' : problem ?? 'Four numbers open your school sheet.'}</span>}
          />
          <button type="button" className="btn btn-quiet" disabled={busy} onClick={() => { setChosen(null); setPin(''); setProblem(null); }}>
            Back to the board
          </button>
        </section>
      </div>
    );
  }

  // ── the open sheet ───────────────────────────────────────────────────────
  const left = sheet.cells_total - sheet.cells_done;
  const pct = sheet.progress;

  const toggle = (cellId: string, done: boolean) => {
    if (busy) return;
    setBusy(true);
    fetch(`/api/panel/m/school/${done ? 'uncheck' : 'check'}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ student: sheet.student.id, pin, cell: cellId }),
    })
      .then(async (res) => {
        if (!res.ok) throw new Error(`the wall refused (${res.status})`);
        reload(sheet.student.id);
      })
      .catch((error: unknown) => setProblem(String((error as Error).message)))
      .finally(() => setBusy(false));
  };

  return (
    <div className="wall-school-open">
      <header className="wall-school-open-head">
        <button type="button" className="wall-school-back card" onClick={() => { setChosen(null); setPin(''); setSheet(null); setProblem(null); }}>
          ‹ Everyone
        </button>
        <PersonMark shape="avatar" id={sheet.student.id} glyph={sheet.student.name.slice(0, 1)} />
        <b className="wall-school-open-name">{sheet.student.name}</b>
        <span className="wall-school-open-week">{weekLabel(sheet.week_of)}</span>
        <span
          className="wall-school-ring"
          style={{ background: `conic-gradient(var(--accent-2) ${pct}%, var(--line-soft) 0)` }}
          aria-label={`${pct}% checked this week`}
        >
          <span>{pct}%</span>
        </span>
      </header>
      <p className="wall-school-open-count">
        {left === 0
          ? 'All done — Dad checks before Shabbat dinner!'
          : `${left} boxes left · due ${new Date(`${sheet.due_day}T12:00:00Z`).toLocaleDateString(undefined, { weekday: 'long' })} night`}
      </p>
      {problem ? <p role="alert" className="wall-school-problem">{problem}</p> : null}
      <ul className="wall-school-open-items">
        {sheet.items.map((item) => (
          <li className="wall-school-open-item" key={item.id}>
            <span className="wall-school-open-subject">{item.subject}</span>
            <span className="wall-school-open-cells">
              {item.cells.map((cell) => (
                <button
                  type="button"
                  key={cell.id}
                  className={`wall-school-open-cell${cell.done ? ' is-done' : ''}`}
                  data-done={cell.done ? 'true' : 'false'}
                  disabled={busy}
                  onClick={() => toggle(cell.id, cell.done)}
                >
                  {cell.label}
                </button>
              ))}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}