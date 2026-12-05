/**
 * The note's paint bucket (fill.ts): the region under a tap, its outline,
 * and the line a fill is saved as. The rules here hold fill.ts to ink.ts —
 * a fill is an ordinary line the server already keeps — and to the note's
 * stated size: small, closed, and never more than a few kilobytes.
 */
import { describe, expect, test } from 'bun:test';
import {
  dilateMask,
  FILL_INK_RGB,
  FILL_LEAST_PIXELS,
  FILL_MAX_POINTS,
  FILL_RASTER,
  fillStroke,
  fillStrokeFromPoints,
  floodMask,
  maskCount,
  toFillPoints,
  touchesEdge,
  traceOutline,
  type FillRaster,
} from '../client/src/wall/note/fill.ts';
import { paintLine, strokeBytes, noteFullness } from '../client/src/wall/note/ink.ts';
import { inkWords } from '../client/src/wall/note/words.ts';
import { line, recorder, colour } from './wall-note-rig.ts';

const W = 100;
const H = 80;

/** A plain image: every pixel a colour, transparent by default. */
function image(width: number, height: number): { data: Uint8ClampedArray; set: (x: number, y: number, rgba: readonly number[]) => void } {
  const data = new Uint8ClampedArray(width * height * 4);
  return {
    data,
    set(x, y, rgba) {
      const at = (y * width + x) * 4;
      data[at] = rgba[0]!;
      data[at + 1] = rgba[1]!;
      data[at + 2] = rgba[2]!;
      data[at + 3] = rgba[3] ?? 255;
    },
  };
}

/** An image holding one solid ink square at [x0,y0]-[x1,y1), on transparent paper. */
function squareInk(x0: number, y0: number, x1: number, y1: number, rgba: readonly number[]) {
  const shot = image(W, H);
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) shot.set(x, y, rgba);
  return shot;
}

const BLUE = [...FILL_INK_RGB.blue, 255];

describe('the region under a tap (fill.ts)', () => {
  test('a flood holds the ink it was tapped on, and only what is joined to it', () => {
    const shot = squareInk(10, 10, 20, 20, BLUE);
    const inside = floodMask(shot.data, W, H, [15, 15])!;
    expect(maskCount(inside)).toBe(100);
    expect(inside[10 * W + 10]).toBe(1);
    expect(inside[25 * W + 25]).toBe(0);
    // A tap beside the square floods the paper around it, not the square.
    const paper = floodMask(shot.data, W, H, [50, 50])!;
    expect(paper[15 * W + 15]).toBe(0);
    expect(maskCount(paper)).toBe(W * H - 100);
  });

  test('a tap off the raster pours nothing', () => {
    const shot = squareInk(10, 10, 20, 20, BLUE);
    expect(floodMask(shot.data, W, H, [-1, 5])).toBeNull();
    expect(floodMask(shot.data, W, H, [W, 5])).toBeNull();
  });

  test('a region grows to cover a pen line fringe, and says when it reaches the edge', () => {
    const shot = squareInk(10, 10, 20, 20, BLUE);
    const inside = floodMask(shot.data, W, H, [15, 15])!;
    expect(touchesEdge(inside, W, H)).toBe(false);
    const grown = dilateMask(inside, W, H, 1);
    expect(maskCount(grown)).toBe(12 * 12); // one pixel on every side
    const paper = floodMask(shot.data, W, H, [50, 50])!;
    expect(touchesEdge(paper, W, H)).toBe(true); // the whole note
  });
});

describe('the region outlined (fill.ts)', () => {
  test('a walk around the border starts at its first pixel and closes', () => {
    const shot = squareInk(10, 10, 20, 20, BLUE);
    const grown = dilateMask(floodMask(shot.data, W, H, [15, 15])!, W, H, 1);
    const outline = traceOutline(grown, W, H)!;
    expect(outline.length).toBeGreaterThanOrEqual(12 * 4 - 4); // a square's border
    expect(outline[0]).toEqual([9, 9]); // the first pixel of the border, found row by row
    const [lx, ly] = outline[outline.length - 1]!;
    expect(Math.abs(lx - 9) + Math.abs(ly - 9)).toBeLessThanOrEqual(2); // the walk ends where it began
    for (const [x, y] of outline) {
      expect(x).toBeGreaterThanOrEqual(9);
      expect(x).toBeLessThanOrEqual(21);
      expect(y).toBeGreaterThanOrEqual(9);
      expect(y).toBeLessThanOrEqual(21);
    }
  });

  test('a mask with nothing in it is no walk at all', () => {
    expect(traceOutline(new Uint8Array(W * H), W, H)).toBeNull();
  });

  test("the outline read back onto the sheet: thinned, in the note's own points, closed", () => {
    const shot = image(FILL_RASTER.width, FILL_RASTER.height);
    for (let y = 200; y < 400; y++) for (let x = 300; x < 600; x++) shot.set(x, y, BLUE);
    const grown = dilateMask(floodMask(shot.data, FILL_RASTER.width, FILL_RASTER.height, [400, 300])!, FILL_RASTER.width, FILL_RASTER.height, 2);
    const points = toFillPoints(traceOutline(grown, FILL_RASTER.width, FILL_RASTER.height)!);
    expect(points.length).toBeLessThanOrEqual(FILL_MAX_POINTS);
    expect(points.length).toBeGreaterThanOrEqual(4);
    const [fx, fy] = points[0]!;
    const [lx, ly] = points[points.length - 1]!;
    expect([lx, ly]).toEqual([fx, fy]); // closed, so paintLine paints it filled
    for (const [x, y] of points) {
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThanOrEqual(1000);
      expect(y).toBeGreaterThanOrEqual(0);
      expect(y).toBeLessThanOrEqual(1000);
      expect(Number.isInteger(x)).toBe(true);
      expect(Number.isInteger(y)).toBe(true);
    }
  });
});

describe("the fill's own line (fill.ts, ink.ts)", () => {
  test('a polygon becomes an ordinary line of the note, small and closed', () => {
    const stroke = fillStrokeFromPoints([[10, 10], [900, 10], [900, 900], [10, 900], [10, 10]], 'green', 2, () => 'nfill0001')!;
    expect(stroke.id).toBe('nfill0001');
    expect(stroke.c).toBe('green');
    expect(stroke.w).toBe(2);
    expect(stroke.p.length).toBe(5);
    expect(strokeBytes(stroke)).toBeLessThanOrEqual(8 * 1024);
  });

  test('a shape too few points to hold is not a fill', () => {
    expect(fillStrokeFromPoints([[0, 0], [500, 500]], 'blue', 1, () => 'nfill0002')).toBeNull();
  });

  test('a closed line is painted as a filled shape; an open one is not', () => {
    const closed = recorder();
    paintLine(closed.ctx, { p: [[100, 100], [900, 100], [900, 900], [100, 100]], c: 'blue', w: 2 }, { width: 1000, height: 611 }, colour);
    expect(closed.ops).toContain('close');
    expect(closed.ops).toContain('fill source-over token:blue');
    const open = recorder();
    paintLine(open.ctx, { p: [[100, 100], [900, 100], [900, 900]], c: 'blue', w: 2 }, { width: 1000, height: 611 }, colour);
    expect(open.ops).not.toContain('close');
    expect(open.ops).not.toContain('fill source-over token:blue');
  });
});

describe("pouring on the wall's own raster (fill.ts fillStroke)", () => {
  /** A raster that answers with a fixed image, so the pour runs without a document. */
  const fakeRaster = (shot: { data: Uint8ClampedArray; width: number; height: number }): FillRaster => {
    const rec = recorder();
    return { ctx: rec.ctx, pixels: () => ({ data: shot.data, width: shot.width, height: shot.height }) };
  };

  test('a tap inside a drawn shape pours that shape, as one closed line in the ink in hand', () => {
    // A red square on the sheet's own raster, at note points 300-600 by 300-600 (of 1000).
    const shot = image(FILL_RASTER.width, FILL_RASTER.height);
    for (let y = 183; y < 367; y++) {
      for (let x = 300; x < 600; x++) shot.set(x, y, [...FILL_INK_RGB.red, 255]);
    }
    // The shape itself is what the flood finds: tap on the square's own ink.
    const stroke = fillStroke([], [450, 340], 'blue', 3, () => 'nfill0003', fakeRaster({ data: shot.data, width: FILL_RASTER.width, height: FILL_RASTER.height }))!;
    expect(stroke).not.toBeNull();
    expect(stroke.c).toBe('blue');
    expect(stroke.w).toBe(3);
    const [fx, fy] = stroke.p[0]!;
    const [lx, ly] = stroke.p[stroke.p.length - 1]!;
    expect([lx, ly]).toEqual([fx, fy]);
    expect(stroke.p.length).toBeLessThanOrEqual(FILL_MAX_POINTS);
    expect(strokeBytes(stroke)).toBeLessThanOrEqual(8 * 1024);
    // The polygon spans the shape it poured, not a corner of it: its bounds
    // hold the square (note points 300-600 by 300-600, grown a little).
    const xs = stroke.p.map(([px]) => px);
    const ys = stroke.p.map(([, py]) => py);
    expect(Math.min(...xs)).toBeGreaterThan(280);
    expect(Math.max(...xs)).toBeLessThan(620);
    expect(Math.min(...ys)).toBeGreaterThan(280);
    expect(Math.max(...ys)).toBeLessThan(620);
  });

  test("a tap on open paper fills the whole note: the sheet's own rectangle", () => {
    const shot = image(FILL_RASTER.width, FILL_RASTER.height);
    for (let y = 100; y < 200; y++) for (let x = 100; x < 200; x++) shot.set(x, y, BLUE);
    const whole = fillStroke([], [800, 500], 'gold', 1, () => 'nfill0004', fakeRaster({ data: shot.data, width: FILL_RASTER.width, height: FILL_RASTER.height }))!;
    expect(whole.p).toEqual([[0, 0], [1000, 0], [1000, 1000], [0, 1000], [0, 0]]);
    expect(whole.c).toBe('gold');
  });

  test('a tap off the sheet, a region too small, and no raster at all pour nothing', () => {
    const shot = image(FILL_RASTER.width, FILL_RASTER.height);
    const raster = fakeRaster({ data: shot.data, width: FILL_RASTER.width, height: FILL_RASTER.height });
    expect(fillStroke([], [1001, 500], 'blue', 1, () => 'nfill0005', raster)).toBeNull();
    expect(fillStroke([], [-5, 500], 'blue', 1, () => 'nfill0006', raster)).toBeNull();
    // A dot of ink smaller than the least region there is.
    const dot = image(20, 20);
    for (let y = 8; y < 11; y++) for (let x = 8; x < 11; x++) dot.set(x, y, BLUE);
    expect(maskCount(floodMask(dot.data, 20, 20, [9, 9])!)).toBeLessThan(FILL_LEAST_PIXELS);
    expect(fillStroke([], [450, 450], 'blue', 1, () => 'nfill0007', fakeRaster({ data: new Uint8ClampedArray(0), width: 0, height: 0 }))).toBeNull();
  });
});

describe("the ink jar's measure of the note (ink.ts, words.ts)", () => {
  const lines = (count: number) => Array.from({ length: count }, (_, i) => line(`jar${i}`));

  test('a clean sheet and a small note stand near empty, however many points one line holds', () => {
    expect(noteFullness([])).toBe(0);
    const small = noteFullness([line('jar1')]);
    expect(small).toBeGreaterThan(0);
    expect(small).toBeLessThan(0.01);
    // One very long line costs ink, not lines: 2000 points is about a seventh of the note.
    const long = noteFullness([{ id: 'jar2', p: Array.from({ length: 2000 }, (_, i) => [i % 1001, 500] as [number, number]), c: 'blue', w: 2 }]);
    expect(long).toBeGreaterThan(0.1);
    expect(long).toBeLessThan(0.5);
  });

  test('the fuller measure wins: half the lines says half, four fifths says almost out, all says so too', () => {
    expect(noteFullness(lines(200))).toBeCloseTo(0.5);
    expect(noteFullness(lines(320))).toBeCloseTo(0.8);
    expect(noteFullness(lines(400))).toBe(1);
  });

  test("the jar's words say the state outright, at the thresholds", () => {
    expect(inkWords(0)).toBe('plenty of ink');
    expect(inkWords(0.49)).toBe('plenty of ink');
    expect(inkWords(0.5)).toBe('the note is filling');
    expect(inkWords(0.79)).toBe('the note is filling');
    expect(inkWords(0.8)).toBe('almost out of ink');
    expect(inkWords(1)).toBe('almost out of ink');
  });
});
