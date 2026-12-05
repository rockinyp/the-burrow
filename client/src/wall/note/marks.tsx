/**
 * The note's line marks (run ISA wall-kit F6): small pictures
 * drawn as hidden SVG in the ink of the control they sit in. The Pi has no
 * emoji font, so none is a glyph, and none says anything alone: the words
 * beside each say what it is.
 */
import type { ReactElement } from 'react';

export type NoteMarkKind = 'close' | 'undo' | 'clear' | 'pen' | 'eraser' | 'bucket' | 'tick' | 'saved' | 'owed' | 'plus' | 'arrow';

const PATHS: Record<NoteMarkKind, ReactElement> = {
  close: <path d="M13 13l22 22M35 13L13 35" />,
  undo: <><path d="M18 14L9 23l9 9" /><path d="M10 23h18a10 10 0 0 1 0 20h-6" /></>,
  clear: <><path d="M12 6h18l8 8v28H12z" /><path d="M30 6v8h8M17 33c3-6 6 2 9-3s5-1 6 1" /></>,
  pen: <><path className="wall-note-pen-body" d="M10 30l26-14 5 6-26 14z" /><path d="M10 30l-6 7 9-1M28 20l5 6" /></>,
  eraser: <><path className="wall-note-eraser-body" d="M8 30l18-18 12 12-18 18H14z" /><path d="M17 21l12 12M10 44h28" /></>,
  bucket: <><path d="M12 17L28 8l9 12-10 17-13-3z" /><path d="M12 17C13 7 24 3 28 8" /><path className="wall-note-pen-body" d="M8 27c-2 3.2-3.2 5.2-3.2 7.2a3.6 3.6 0 0 0 7.2 0c0-2-1.6-4-4-7.2z" /></>,
  tick: <><circle cx="24" cy="24" r="18" /><path d="M15 24l6 6 12-13" /></>,
  saved: <path d="M10 25l9 9 19-20" />,
  owed: <><circle cx="24" cy="24" r="16" /><path d="M24 14v11l7 5" /></>,
  plus: <path d="M24 10v28M10 24h28" />,
  arrow: <path d="M8 24h30M28 14l10 10-10 10" />,
};

export function NoteMark({ kind }: { kind: NoteMarkKind }) {
  return (
    <svg className={`wall-note-mark wall-note-mark-${kind}`} viewBox="0 0 48 48" aria-hidden="true" focusable="false">
      {PATHS[kind]}
    </svg>
  );
}

/**
 * The ink jar by the saving card: how much ink the note has left, shown as the
 * liquid in a jar (run ISA wall-kit F6). `used` is how full the note stands
 * (ink.ts, noteFullness), 0 a clean sheet to 1 the note is full; the jar
 * empties as the note fills. Empty, the glass and its sliver go red — but the
 * words beside it always say the state outright, never the jar alone.
 */
export function NoteJar({ used }: { used: number }) {
  const level = Math.min(1, Math.max(0, used));
  // The liquid left, poured down to the jar's floor: the clip holds it inside
  // the glass, so its bottom edge runs under the glass's own stroke — no gap
  // between the ink and the jar's bottom. Full holds 37 units, down to a
  // 2-unit sliver when empty.
  const height = Math.max(2, 37 * (1 - level));
  const top = 51.5 - height;
  return (
    <svg className={`wall-note-jar${level >= 1 ? ' wall-note-jar-empty' : ''}`} viewBox="0 0 56 56" aria-hidden="true" focusable="false">
      <defs>
        <clipPath id="wall-note-jar-clip">
          <path d="M20 10h16v6c6 3 9 8 9 15v14a5 5 0 0 1-5 5H16a5 5 0 0 1-5-5V31c0-7 3-12 9-15z" />
        </clipPath>
      </defs>
      <rect className="wall-note-jar-liquid" x="11" y={top} width="34" height={height} clipPath="url(#wall-note-jar-clip)" />
      <path className="wall-note-jar-glass" d="M20 10h16v6c6 3 9 8 9 15v14a5 5 0 0 1-5 5H16a5 5 0 0 1-5-5V31c0-7 3-12 9-15z" />
      <path className="wall-note-jar-glass" d="M18 6h20M24 6v4M32 6v4" />
    </svg>
  );
}
