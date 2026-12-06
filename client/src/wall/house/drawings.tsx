/**
 * THE HOUSE'S DOOR DRAWINGS (Schmoyer HQ fork, 2026-12-05): the garage's
 * three-bay front and the driveway's two-leaf gate, hand-inked in the wall's
 * own ink (`--map-ink`), as Tim approved them.
 *
 * Each drawing carries its state in itself, and MOVES between them: the
 * garage's dark opening grows from the ground up while the door rolls
 * inside; the gate's leaves cross-fade between shut and swung back.
 */
import { useId } from 'react';

/** The wall's drawing ink, so the drawings sit in the map's own hand. */
export const HOUSE_INK = 'var(--map-ink, #3a2213)';

export type DoorPhase = 'open' | 'closed' | 'opening' | 'closing';

/** The garage: the dark opening grows from the ground up while the door rolls inside. */
export function GarageDrawing({ phase = 'closed' }: { phase?: DoorPhase }) {
  const mesh = useId();
  const openish = phase === 'open' || phase === 'opening';
  return (
    <svg viewBox="0 0 770 300" className="house-drawing" role="img" aria-label={openish ? 'the garage, its door rolled inside' : 'the garage, its door down'}>
      <g stroke={HOUSE_INK} strokeLinecap="round" strokeLinejoin="round" fill="none">
        <path d="M6 280 L764 280" strokeWidth="5" />
        {/* the one roofline: entry shed, gable over the stone bay, slope to the crop */}
        <path d="M24 150 L104 116 L204 40 L304 116 L756 150" strokeWidth="6" />
        <path d="M36 144 L112 112 L204 54 L296 112 L744 146" strokeWidth="2" opacity=".5" />
        {/* the entry alcove, shake siding, the red man-door */}
        <rect x="24" y="150" width="80" height="130" strokeWidth="5" fill="var(--surface-2, #f0e4c9)" />
        <g strokeWidth="1.6" opacity=".6">
          <path d="M30 160 h68 M30 170 h68 M30 180 h68 M30 190 h68 M30 200 h68 M30 210 h68 M30 220 h68 M30 230 h68 M30 240 h68 M30 250 h68 M30 260 h68 M30 270 h68" />
        </g>
        <rect x="36" y="176" width="44" height="104" strokeWidth="4" fill="var(--accent, #8e2b2b)" />
        <rect x="41" y="184" width="34" height="36" strokeWidth="2.5" fill="var(--surface-2, #f0e4c9)" />
        <path d="M41 196 h34 M41 208 h34 M58 184 v36 M41 202 h13 M54 202 h21" strokeWidth="1.6" />
        <circle cx="72" cy="252" r="3.5" strokeWidth="2.5" fill="var(--surface-3, #e6d5b2)" />
        {/* the stone gable bay */}
        <rect x="104" y="140" width="200" height="140" rx="2" strokeWidth="5" fill="var(--surface-2, #f0e4c9)" />
        {/* the left door, shut — it blinks its warning, then the dark opening
            grows over it as the door rolls inside */}
        <g className={`house-door-shut${phase === 'opening' ? ' is-warning' : ''}`}>
          <rect x="124" y="172" width="160" height="108" rx="2" strokeWidth="4.5" fill="var(--surface, #f8f0de)" />
          <path d="M130 200 h148 M130 228 h148 M130 256 h148" strokeWidth="3" />
          <rect x="142" y="178" width="42" height="16" rx="2" strokeWidth="2.5" fill="var(--surface-3, #e6d5b2)" />
          <rect x="222" y="178" width="42" height="16" rx="2" strokeWidth="2.5" fill="var(--surface-3, #e6d5b2)" />
        </g>
        <g className={`house-door-open${phase === 'open' ? ' is-open' : phase === 'opening' ? ' is-opening' : phase === 'closing' ? ' is-closing' : ''}`}>
          <rect x="124" y="172" width="160" height="108" rx="2" strokeWidth="4.5" fill="var(--bg-2, #0a302e)" />
        </g>
        {/* the brick wall, cropped just past the right door */}
        <rect x="304" y="150" width="440" height="130" strokeWidth="5" fill="var(--surface-2, #f0e4c9)" />
        <g strokeWidth="1.4" opacity=".55">
          <path d="M312 176 h424 M312 202 h424 M312 228 h424 M312 254 h424" />
          <path d="M340 150 v26 M420 176 v26 M500 202 v26 M580 228 v26 M660 176 v26 M720 202 v26 M620 254 v26 M700 150 v26" />
        </g>
        {/* the pillar between left and middle doors */}
        <rect x="310" y="150" width="28" height="52" stroke="none" fill="var(--accent, #8e2b2b)" opacity=".9" />
        <rect x="310" y="202" width="28" height="56" fill="none" stroke="var(--accent, #8e2b2b)" strokeWidth="4.5" />
        <rect x="308" y="256" width="32" height="24" strokeWidth="3.5" fill="var(--surface-3, #e6d5b2)" />
        {/* the middle door */}
        <rect x="344" y="172" width="160" height="108" rx="2" strokeWidth="4.5" fill="var(--surface, #f8f0de)" />
        <path d="M350 200 h148 M350 228 h148 M350 256 h148" strokeWidth="3" />
        <rect x="362" y="178" width="42" height="16" rx="2" strokeWidth="2.5" fill="var(--surface-3, #e6d5b2)" />
        <rect x="442" y="178" width="42" height="16" rx="2" strokeWidth="2.5" fill="var(--surface-3, #e6d5b2)" />
        {/* the pillar between middle and right doors */}
        <rect x="524" y="150" width="28" height="52" stroke="none" fill="var(--accent, #8e2b2b)" opacity=".9" />
        <rect x="524" y="202" width="28" height="56" fill="none" stroke="var(--accent, #8e2b2b)" strokeWidth="4.5" />
        <rect x="522" y="256" width="32" height="24" strokeWidth="3.5" fill="var(--surface-3, #e6d5b2)" />
        {/* the right door; the wall crops just past it */}
        <rect x="576" y="172" width="160" height="108" rx="2" strokeWidth="4.5" fill="var(--surface, #f8f0de)" />
        <path d="M582 200 h148 M582 228 h148 M582 256 h148" strokeWidth="3" />
        <rect x="594" y="178" width="42" height="16" rx="2" strokeWidth="2.5" fill="var(--surface-3, #e6d5b2)" />
        <rect x="674" y="178" width="42" height="16" rx="2" strokeWidth="2.5" fill="var(--surface-3, #e6d5b2)" />
      </g>
      <defs>
        <pattern id={mesh} width="10" height="10" patternUnits="userSpaceOnUse">
          <path d="M0 0h10M0 0v10" stroke={HOUSE_INK} strokeWidth="1" opacity=".5" />
        </pattern>
      </defs>
    </svg>
  );
}

export function GateDrawing({ open }: { open: boolean }) {
  return (
    <svg viewBox="0 0 900 300" className="house-drawing" role="img" aria-label={open ? 'the gate, both leaves swung back' : 'the gate, two gates shut, meeting in the middle'}>
      <g stroke={HOUSE_INK} strokeLinecap="round" strokeLinejoin="round" fill="none">
        <path d="M60 280 L840 280" strokeWidth="5" />
        {/* the posts */}
        <rect x="170" y="80" width="30" height="200" strokeWidth="6" fill="var(--surface-3, #e6d5b2)" />
        <path d="M180 140 h18 M180 180 h18 M180 220 h18" strokeWidth="2.5" opacity=".7" />
        <path d="M170 80 q15 -22 30 0" strokeWidth="4" />
        <rect x="700" y="80" width="30" height="200" strokeWidth="6" fill="var(--surface-3, #e6d5b2)" />
        <path d="M710 140 h18 M710 180 h18 M710 220 h18" strokeWidth="2.5" opacity=".7" />
        <path d="M700 80 q15 -22 30 0" strokeWidth="4" />
        {/* the two leaves, shut: meeting in the middle */}
        <g className={`house-gate-shut${open ? ' is-open' : ''}`}>
          <rect x="204" y="110" width="240" height="154" strokeWidth="6" />
          <rect x="458" y="110" width="240" height="154" strokeWidth="6" />
          <path d="M204 172 h240 M458 172 h240" strokeWidth="5" />
          <path d="M204 234 h240 M458 234 h240" strokeWidth="5" />
          <path d="M204 264 h240 M458 264 h240" strokeWidth="5" />
          <g strokeWidth="3.5">
            <path d="M230 110 v154 M262 110 v154 M294 110 v154 M326 110 v154 M358 110 v154 M390 110 v154 M420 110 v154" />
            <path d="M482 110 v154 M514 110 v154 M546 110 v154 M578 110 v154 M610 110 v154 M642 110 v154 M674 110 v154" />
          </g>
        </g>
        {/* the two leaves, open: swung back to their posts */}
        <g className={`house-gate-open${open ? ' is-open' : ''}`}>
          <path d="M204 110 L100 140 L100 264 L204 264 Z" strokeWidth="6" />
          <path d="M204 172 L104 172 M204 234 L102 234 M204 264 L100 264" strokeWidth="5" />
          <path d="M126 133 v131 M150 134 v130 M174 136 v128" strokeWidth="3" />
          <path d="M696 110 L800 140 L800 264 L696 264 Z" strokeWidth="6" />
          <path d="M696 172 L796 172 M696 234 L798 234 M696 264 L800 264" strokeWidth="5" />
          <path d="M774 133 v131 M750 134 v130 M726 136 v128" strokeWidth="3" />
          <path d="M320 220 q130-60 260 0" strokeWidth="2" opacity=".35" strokeDasharray="6 8" />
        </g>
      </g>
    </svg>
  );
}