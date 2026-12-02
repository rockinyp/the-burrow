import { useMemo } from 'react';
import type { SchoolSheet } from '../../api.ts';
import { PersonMark } from '../people/match.ts';
import { WallFit } from './WallFit.tsx';

/**
 * THE SCHOOL SHEETS on the wall: the FAMILY door's second page. Each student's
 * week — subject rows and their check-off cells, live from the school block —
 * with the Thursday ring beside the name. Two rows of three (six students),
 * each cell a touch target at the 64px contract minimum.
 *
 * The wall writes nothing here: checking a cell is the kid's PIN door. This
 * page is the family's schoolwork at a glance — who's done, who's mid-week.
 */

function ring(pct: number): string {
  return `conic-gradient(var(--done, #3e7d4f) ${pct}%, var(--line, #e2d9c6) 0)`;
}

function SheetCard({ sheet }: { sheet: SchoolSheet }) {
  const due = new Date(`${sheet.due_day}T12:00:00Z`).toLocaleDateString(undefined, {
    month: 'short', day: 'numeric',
  });
  return (
    <div className="wall-school-card card" data-school-sheet={sheet.id}>
      <div className="wall-school-head">
        <PersonMark shape="avatar" id={sheet.student.id} />
        <b className="wall-school-name">{sheet.student.name}</b>
        <span
          className="wall-school-ring"
          style={{ background: ring(sheet.progress) }}
          aria-label={`${sheet.progress}% of this week's boxes are checked`}
        >
          <span>{sheet.progress}%</span>
        </span>
      </div>
      <p className="wall-school-due">
        {sheet.cells_done}/{sheet.cells_total} boxes · due {due}
      </p>
      <ul className="wall-school-items">
        {sheet.items.map((item) => (
          <li className="wall-school-item" key={item.id}>
            <span className="wall-school-subject">{item.subject}</span>
            <span className="wall-school-cells">
              {item.cells.map((cell) => (
                <span key={cell.id} className="wall-school-cell" data-done={cell.done ? 'true' : 'false'}>
                  {cell.label}
                </span>
              ))}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** The School page: every student's sheet for the week, in family order. */
export function WallSchool({ sheets }: { sheets: readonly SchoolSheet[] }) {
  const ordered = useMemo(() => [...sheets].sort((a, b) => a.student.name.localeCompare(b.student.name)), [sheets]);
  if (ordered.length === 0) {
    return <p className="wall-pane-empty">No school sheets are on the wall this week.</p>;
  }
  return (
    <div className="wall-school-grid" data-count={ordered.length}>
      {ordered.map((sheet) => <SheetCard key={sheet.id} sheet={sheet} />)}
    </div>
  );
}