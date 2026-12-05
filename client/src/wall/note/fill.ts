/**
 * The note's paint bucket (run ISA wall-kit F6): a tap on the sheet floods
 * the region under it with the ink in hand, or the whole note when the tap
 * lands on open paper. No React and no DOM in the finding of the region, so
 * the rules are proven with plain values.
 *
 * A fill is saved as an ordinary line: a closed polygon of whole-number
 * points from 0 to 1000, its first point repeated at its end, carrying the ink
 * it was poured with and the pen's width. The server holds it like any line
 * (server/modules/owlery/note.ts checks the same shape); `paintLine` (ink.ts)
 * paints a closed line as a filled shape, so the note shows it solid. Undo
 * takes a fill back like any line, the eraser rubs it out, and a fill's
 * outline is kept small — at most `FILL_MAX_POINTS` points, a few kilobytes —
 * so fills never crowd the note's stated size.
 *
 * How the region is found, in order:
 *
 * 1. The note as it stands is painted alone onto a raster canvas at the
 *    note's own scale (1000 by 611, the sheet's proportion), each ink a flat
 *    colour, so a region is told by its pixels and nothing else.
 * 2. The pixel under the tap seeds a flood: every pixel within
 *    `TOLERANCE` of the seed's colour, joined to it, is the region.
 * 3. The region is grown by `DILATE` pixels, so the anti-aliased fringe of a
 *    pen line is covered instead of ringing the fill.
 * 4. A region grown to the raster's edge is the whole note: the fill is the
 *    sheet's own rectangle. Any other region is traced around its border
 *    (a clockwise neighbour sweep) and the walk is the fill's polygon.
 * 5. The polygon is thinned to at most `FILL_MAX_POINTS` corners, its points
 *    read back onto the note's 0-to-1000 sheet, and it is closed by repeating
 *    its first point — the mark `paintLine` knows to fill.
 */
import { paintNote, strokeBytes, type InkContext, type NoteInkId, type NoteStroke, type NoteWidth } from './ink.ts';

/** The raster the note is painted on to find a region: the sheet's proportion at the note's own scale. */
export const FILL_RASTER = { width: 1000, height: 611 } as const;
/** How unlike the seed a pixel may be and still be inside the region (RGBA distance, 0-442). */
export const TOLERANCE = 60;
/** How many pixels the region grows, to cover a pen line's anti-aliased fringe. */
export const DILATE = 2;
/** The most points a fill's polygon holds, so a fill stays a few kilobytes of ink. */
export const FILL_MAX_POINTS = 300;
/** A region smaller than this many pixels is a slip, not a shape: nothing is poured. */
export const FILL_LEAST_PIXELS = 12;
/** A traced border walks a pixel at most this many times before the walk is taken as it stands. */
const TRACE_AT_MOST = 64_000;

/** Each ink's flat colour on the raster, its token's own value, so regions are told apart truly. */
export const FILL_INK_RGB: Readonly<Record<NoteInkId, readonly [number, number, number]>> = {
  black: [0x1f, 0x24, 0x22],
  blue: [0x1d, 0x4f, 0x91],
  red: [0xa8, 0x23, 0x2e],
  green: [0x1f, 0x6b, 0x45],
  gold: [0x94, 0x70, 0x0f],
};

// ── the region, in plain pixels ───────────────────────────────────────────────

/** The colour distance between two RGBA pixels, 0 when they are the same. */
function apart(pixels: Uint8ClampedArray, one: number, other: number): number {
  const dr = pixels[one] - pixels[other];
  const dg = pixels[one + 1] - pixels[other + 1];
  const db = pixels[one + 2] - pixels[other + 2];
  const da = pixels[one + 3] - pixels[other + 3];
  return Math.sqrt(dr * dr + dg * dg + db * db + da * da);
}

/**
 * Flood the region under `tap` (raster pixels): every pixel within TOLERANCE
 * of the seed's colour, joined to it. `null` when the tap is off the raster.
 */
export function floodMask(pixels: Uint8ClampedArray, width: number, height: number, tap: readonly [number, number]): Uint8Array | null {
  const [tx, ty] = tap;
  if (tx < 0 || ty < 0 || tx >= width || ty >= height) return null;
  const seed = (ty * width + tx) * 4;
  const region = new Uint8Array(width * height);
  const seen = new Uint8Array(width * height);
  const queue: number[] = [ty * width + tx];
  seen[ty * width + tx] = 1;
  while (queue.length) {
    const at = queue.pop()!;
    region[at] = 1;
    const x = at % width;
    const y = (at - x) / width;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
      const next = ny * width + nx;
      if (seen[next] || apart(pixels, next * 4, seed) > TOLERANCE) continue;
      seen[next] = 1;
      queue.push(next);
    }
  }
  return region;
}

/** Grow a mask by one pixel on every side, `times` over. */
export function dilateMask(mask: Uint8Array, width: number, height: number, times = DILATE): Uint8Array {
  let now = mask;
  for (let step = 0; step < times; step++) {
    const grown = new Uint8Array(width * height);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if (!now[y * width + x]) continue;
        for (let dy = -1; dy <= 1; dy++) {
          const ny = y + dy;
          if (ny < 0 || ny >= height) continue;
          for (let dx = -1; dx <= 1; dx++) {
            const nx = x + dx;
            if (nx < 0 || nx >= width) continue;
            grown[ny * width + nx] = 1;
          }
        }
      }
    }
    now = grown;
  }
  return now;
}

/** How many pixels a mask holds. */
export function maskCount(mask: Uint8Array): number {
  let count = 0;
  for (const one of mask) if (one) count++;
  return count;
}

/** Whether a mask reaches the raster's edge: the whole note, not a shape. */
export function touchesEdge(mask: Uint8Array, width: number, height: number): boolean {
  for (let x = 0; x < width; x++) if (mask[x] || mask[(height - 1) * width + x]) return true;
  for (let y = 0; y < height; y++) if (mask[y * width] || mask[y * width + width - 1]) return true;
  return false;
}

// ── the region's outline, walked ─────────────────────────────────────────────

/** The eight neighbours around a pixel, clockwise from west. */
const NEIGHBOURS = [[-1, 0], [-1, -1], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1]] as const;

/**
 * Walk a mask's border, clockwise (Moore tracing): the outline as raster
 * pixels, ending where it began. The walk keeps the outside pixel it last
 * scanned beside it (`b`) and looks around the current pixel from there,
 * clockwise, so it follows the border and never cuts across a region.
 * `null` when the mask holds nothing or the walk never closes.
 */
export function traceOutline(mask: Uint8Array, width: number, height: number): [number, number][] | null {
  const inside = (x: number, y: number) => x >= 0 && y >= 0 && x < width && y < height && mask[y * width + x] === 1;
  let startX = -1;
  let startY = -1;
  for (let y = 0; startY < 0 && y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (inside(x, y)) {
        startX = x;
        startY = y;
        break;
      }
    }
  }
  if (startX < 0) return null;
  const outline: [number, number][] = [];
  let x = startX;
  let y = startY;
  // The outside pixel the walk came in from: west of the start, the way the scan found it.
  let bx = startX - 1;
  let by = startY;
  for (let step = 0; step < TRACE_AT_MOST; step++) {
    outline.push([x, y]);
    let bi = -1;
    for (let d = 0; d < 8; d++) {
      if (x + NEIGHBOURS[d][0] === bx && y + NEIGHBOURS[d][1] === by) {
        bi = d;
        break;
      }
    }
    if (bi < 0) return null; // the outside pixel is no neighbour: a walk gone strange
    let found = -1;
    let lastOutside = -1;
    for (let k = 1; k <= 8; k++) {
      const d = (bi + k) % 8;
      if (inside(x + NEIGHBOURS[d][0], y + NEIGHBOURS[d][1])) {
        found = d;
        break;
      }
      lastOutside = d;
    }
    if (found < 0) return null; // a lone pixel: nothing to pour
    if (lastOutside >= 0) {
      bx = x + NEIGHBOURS[lastOutside][0];
      by = y + NEIGHBOURS[lastOutside][1];
    }
    x += NEIGHBOURS[found][0];
    y += NEIGHBOURS[found][1];
    if (x === startX && y === startY) break;
  }
  if (x !== startX || y !== startY) return null; // the walk never closed
  if (outline.length < 3) return null;
  return outline;
}

// ── the fill's line ──────────────────────────────────────────────────────────

/** The whole note as a fill: the sheet's own rectangle, in the note's points, closed. */
export const WHOLE_NOTE_POLYGON: readonly (readonly [number, number])[] = [[0, 0], [1000, 0], [1000, 1000], [0, 1000], [0, 0]];

/**
 * Raster pixels read back onto the note's own sheet — points from 0 to 1000
 * across and down — thinned to at most FILL_MAX_POINTS corners and closed by
 * repeating the first point, so `paintLine` paints the polygon filled.
 */
export function toFillPoints(outline: readonly (readonly [number, number])[]): [number, number][] {
  const step = Math.max(1, Math.ceil(outline.length / (FILL_MAX_POINTS - 1)));
  const points: [number, number][] = [];
  for (let i = 0; i < outline.length; i += step) {
    const [x, y] = outline[i]!;
    points.push([Math.round((x / FILL_RASTER.width) * 1000), Math.round((y / FILL_RASTER.height) * 1000)]);
  }
  const first = points[0]!;
  const last = points[points.length - 1]!;
  if (last[0] !== first[0] || last[1] !== first[1]) points.push([first[0], first[1]]);
  return points;
}

/** The polygon as the line the note saves: its id, the ink poured with, the pen's width. */
export function fillStrokeFromPoints(points: readonly (readonly [number, number])[], ink: NoteInkId, width: NoteWidth, newId: () => string): NoteStroke | null {
  if (points.length < 4) return null; // a polygon and its closing point
  const stroke: NoteStroke = { id: newId(), p: points.map(([x, y]) => [x, y] as [number, number]), c: ink, w: width };
  if (strokeBytes(stroke) > 8 * 1024) return null; // a fill stays a few kilobytes of ink at most
  return stroke;
}

// ── the wall's own filling, the raster in hand ───────────────────────────────

/** The raster's context, as paintNote paints on, and the pixels it holds. */
export type FillRaster = {
  ctx: Parameters<typeof paintNote>[0];
  pixels: () => { data: Uint8ClampedArray; width: number; height: number } | null;
};

/** The wall's raster: a canvas of the note's own scale. `null` where there is no document. */
export function wallRaster(): FillRaster | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = FILL_RASTER.width;
  canvas.height = FILL_RASTER.height;
  const got = canvas.getContext('2d', { willReadFrequently: true });
  if (!got) return null;
  const ctx = got as InkContext;
  return {
    ctx,
    pixels: () => {
      const image = got.getImageData(0, 0, canvas.width, canvas.height);
      return { data: image.data, width: canvas.width, height: canvas.height };
    },
  };
}

/**
 * Pour a fill: the note as it stands, the tap's place on the sheet (points
 * 0 to 1000), the ink and width in hand. The fill's line, ready for the
 * board — or null when the tap is off the sheet, the region too small to
 * pour, or the note's own raster cannot be had (no document).
 */
export function fillStroke(
  strokes: readonly NoteStroke[],
  tap: readonly [number, number],
  ink: NoteInkId,
  width: NoteWidth,
  newId: () => string,
  raster: FillRaster | null = wallRaster(),
): NoteStroke | null {
  const [tx, ty] = tap;
  if (!raster || tx < 0 || ty < 0 || tx > 1000 || ty > 1000) return null;
  const pixel: [number, number] = [
    Math.min(FILL_RASTER.width - 1, Math.round((tx / 1000) * FILL_RASTER.width)),
    Math.min(FILL_RASTER.height - 1, Math.round((ty / 1000) * FILL_RASTER.height)),
  ];
  const colour = (id: NoteInkId) => {
    const [r, g, b] = FILL_INK_RGB[id];
    return `rgb(${r},${g},${b})`;
  };
  paintNote(raster.ctx, strokes, FILL_RASTER, colour);
  const shot = raster.pixels();
  if (!shot) return null;
  const region = floodMask(shot.data, shot.width, shot.height, pixel);
  if (!region || maskCount(region) < FILL_LEAST_PIXELS) return null;
  const grown = dilateMask(region, shot.width, shot.height);
  let points: [number, number][] | null;
  if (touchesEdge(grown, shot.width, shot.height)) {
    points = WHOLE_NOTE_POLYGON.map(([x, y]) => [x, y] as [number, number]);
  } else {
    const outline = traceOutline(grown, shot.width, shot.height);
    points = outline ? toFillPoints(outline) : null;
  }
  if (!points) return null;
  return fillStrokeFromPoints(points, ink, width, newId);
}
