import { useCallback, useEffect, useMemo, useState } from 'react';
import type { SchoolSheet } from '../../api.ts';
import { PersonMark } from '../people/PersonMark.tsx';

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

const PIN_LENGTH = 4;

type WallPerson = { id: string; name: string };

type PinState =
  | { phase: 'entering'; pin: string }
  | { phase: 'wrong' };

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

  const ordered = useMemo(
    () =>
      [...sheets]
        .map((one) => ({ sheet: one, person: people.find((person) => person.id === one.student.id) }))
        .sort((a, b) => (a.person?.name ?? a.sheet.student.name).localeCompare(b.person?.name ?? b.sheet.student.name)),
    [sheets, people],
  );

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
    return (
      <div className="wall-school-roster">
        <div className="wall-school-kids">
          {ordered.map(({ sheet: one, person }) => {
            const name = person?.name ?? one.student.name;
            const left = one.cells_total - one.cells_done;
            return (
              <button
                type="button"
                key={one.id}
                className="wall-school-kid card"
                onClick={() => { setChosen(one.student.id); setPin(''); setProblem(null); setSheet(null); }}
              >
                <PersonMark shape="avatar" id={one.student.id} glyph={name.slice(0, 1)} />
                <span className="wall-school-kid-name">{name}</span>
                <span className="wall-school-kid-count">
                  {one.cells_total === 0
                    ? 'no schoolwork this week'
                    : left === 0
                      ? <span className="all-done">all done this week!</span>
                      : <><b>{left} left</b> of {one.cells_total} this week</>}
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

  const student = ordered.find(({ sheet: one }) => one.student.id === chosen);
  const name = student?.person?.name ?? student?.sheet.student.name ?? 'your';

  // ── the PIN pad ──────────────────────────────────────────────────────────
  if (!sheet) {
    return (
      <div className="wall-school-pin card">
        <p className="wall-school-hint">{name}’s schoolwork — enter your PIN.</p>
        {problem ? <p role="alert" className="wall-school-problem">{problem}</p> : null}
        <div className="wall-school-pad">
          <p className="wall-school-pin-dots" aria-hidden="true">
            {Array.from({ length: PIN_LENGTH }, (_, i) => (
              <span key={i} data-filled={i < pin.length ? '' : undefined} />
            ))}
          </p>
          <div className="wall-school-pad-row">
            {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
              <button key={digit} type="button" className="wall-school-key" disabled={busy} onClick={() => setPin((current) => (current.length < PIN_LENGTH ? current + digit : current))}>
                {digit}
              </button>
            ))}
          </div>
          <div className="wall-school-pad-row">
            <button type="button" className="wall-school-key wall-school-key-0" disabled={busy} onClick={() => setPin((current) => (current.length < PIN_LENGTH ? current + '0' : current))}>0</button>
            <button type="button" className="wall-school-key wall-school-key-back" disabled={busy} onClick={() => setPin((current) => current.slice(0, -1))}>⌫</button>
            <button type="button" className="wall-school-key wall-school-key-out" disabled={busy} onClick={() => { setChosen(null); setPin(''); setProblem(null); }}>Not me</button>
          </div>
        </div>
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
        <span
          className="wall-school-ring"
          style={{ background: `conic-gradient(var(--done, #3e7d4f) ${pct}%, var(--line, #e2d9c6) 0)` }}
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