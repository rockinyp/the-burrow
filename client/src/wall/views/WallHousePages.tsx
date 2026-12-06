/**
 * THE HOUSE, AS TWO PAGES (Schmoyer HQ fork, 2026-12-05): Groceries first
 * (the family's list and Bob), Controls second (the garage door and the
 * driveway gate). The same bar FAMILY carries, so a page is one tap away and
 * neither page scrolls (ISC-2).
 *
 * The drawings carry their state in themselves — a door is down or rolled
 * inside, a gate's leaves meet in the middle or swing back — and a tap
 * sleeps ten seconds while anything moves, so nobody double-fires the
 * opener (Tim's rule, 2026-12-05).
 */
import { useEffect, useRef, useState } from 'react';
import { api, type HouseDoors, type GroceryPanelState } from '../../api.ts';
import { usePat } from '../pat/Pat.tsx';
import { WallViewBar, type WallPage } from './WallViewBar.tsx';
import { GarageDrawing, GateDrawing } from '../house/drawings.tsx';
import type { WallPanel } from '../contract.ts';
import '../house/wall-house.css';

export const HOUSE_PAGES: readonly WallPage[] = [
  { id: 'groceries', label: 'Groceries' },
  { id: 'controls', label: 'Controls' },
];

/** While a door moves, the button sleeps this long (Tim's rule). */
export const HOUSE_MOVE_SLEEP_MS = 10_000;

const GARAGE_WORDS: Record<string, string> = {
  open: 'OPEN',
  closed: 'CLOSED',
  opening: 'OPENING',
  closing: 'CLOSING',
};

export function GarageCard({ doors, moving, onTap }: { doors: HouseDoors | null | undefined; moving: boolean; onTap: () => void }) {
  const garage = doors?.garage ?? null;
  const word = garage ? GARAGE_WORDS[garage.state] ?? garage.state : null;
  const opening = garage !== null && (garage.state === 'open' || garage.state === 'opening');
  return (
    <section className="house-card" aria-label="The garage door">
      <p className="house-kicker">The garage · Aladdin Connect</p>
      <h2>The Garage Door</h2>
      <p className="house-status">
        {garage ? <><span className="house-dot" /> <strong>{word}</strong></> : <><span className="house-dot is-hollow" /> <strong>NOT ANSWERING</strong></>}
      </p>
      <div className="house-drawing-frame"><GarageDrawing open={Boolean(opening)} /></div>
      <button type="button" className="house-action" disabled={moving} onClick={onTap}>
        {moving ? 'moving — the button sleeps' : garage ? (opening ? 'Tap to close' : 'Tap to open') : 'Tap to open'}
      </button>
      <p className="house-foot">A tap starts it moving, the drawing shows which way it is — and the button sleeps ten seconds so nobody double-fires the opener.</p>
    </section>
  );
}

export function GateCard({ doors, moving, onTap }: { doors: HouseDoors | null | undefined; moving: boolean; onTap: () => void }) {
  const gate = doors?.gate ?? null;
  const opening = gate !== null && (gate.state === 'open' || gate.state === 'opening');
  return (
    <section className="house-card" aria-label="The driveway gate">
      <p className="house-kicker">The driveway · ratgdo (coming)</p>
      <h2>The Driveway Gate</h2>
      <p className="house-status">
        {gate ? <><span className="house-dot" /> <strong>{GARAGE_WORDS[gate.state] ?? gate.state}</strong></> : <><span className="house-dot is-hollow" /> <strong>NOT WIRED YET</strong></>}
      </p>
      <div className="house-drawing-frame"><GateDrawing open={Boolean(opening)} /></div>
      <button type="button" className="house-action is-asleep" disabled={!gate || moving} onClick={onTap}>
        {gate ? (moving ? 'moving — the button sleeps' : opening ? 'Tap to close' : 'Tap to open') : 'Tap to open'}
      </button>
      <p className="house-foot">The gate operator has no wire-free way in yet — the ratgdo board lights this up once it&rsquo;s wired. Until then the button stays asleep.</p>
    </section>
  );
}

export function GroceryListCard({ items, dinner }: { items: readonly { id: string; name: string; qty_note: string | null }[]; dinner?: unknown }) {
  return (
    <section className="house-card house-groceries" aria-label="This week's cart">
      <p className="house-kicker">Kroger · the week&rsquo;s list</p>
      <h2>This Week&rsquo;s Cart</h2>
      <div className="house-list">
        {items.length === 0
          ? <p className="house-empty">Nothing has been asked for yet this week. Say it to Bob and it lands here.</p>
          : items.map((item) => (
            <div className="house-row" key={item.id}>
              <span className="house-jar" aria-hidden="true">▣</span>
              <span className="house-item">{item.name}{item.qty_note ? <small> · {item.qty_note}</small> : null}</span>
            </div>
          ))}
      </div>
      <p className="house-foot">Everything anyone asks Bob lands here as it goes in the family&rsquo;s Kroger cart. A wrong add stays on the list, in red, until someone takes it out of the real cart.</p>
    </section>
  );
}

export function BobCard() {
  const pat = usePat();
  return (
    <section className="house-card house-bob-card" aria-label="Tell Bob what you need">
      <h2>Tell Bob what you need</h2>
      <button type="button" className="house-bob-btn" onClick={() => { pat.toggle(); }}>
        <span className="house-bob-orb" aria-hidden="true">
          <svg viewBox="0 0 48 64" fill="none" stroke="currentColor" strokeWidth="2.5">
            <rect x="14" y="6" width="20" height="8" rx="3" />
            <path d="M12 16 q-4 6 -3 16 v22 q0 8 6 8 h14 q6 0 6 -8 v-22 q1 -10 -3 -16 z" fill="rgba(255,255,255,.15)" />
            <ellipse cx="24" cy="44" rx="6" ry="9" fill="currentColor" stroke="none" />
            <circle cx="21" cy="38" r="1.8" fill="var(--accent, #8e2b2b)" stroke="none" />
            <circle cx="27" cy="48" r="1.8" fill="var(--accent, #8e2b2b)" stroke="none" />
          </svg>
        </span>
        <span>
          <span className="house-bob-t1">TELL BOB WHAT YOU NEED</span>
          <span className="house-bob-t2">&ldquo;Bob, we&rsquo;re out of Cheerios.&rdquo;</span>
        </span>
      </button>
      <p className="house-foot">Same Bob as the front page: tap and talk, the same listening and thinking cards, the same soft pulsing edge — and the item flies onto the list.</p>
    </section>
  );
}

export function WallHousePages({ panel, reload, onHome }: {
  panel: WallPanel;
  reload: () => Promise<unknown>;
  onHome: () => void;
}) {
  const [page, setPage] = useState('groceries');
  const [moving, setMoving] = useState(false);
  const sleep = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (sleep.current) clearTimeout(sleep.current); }, []);

  const doors = panel.blocks.map?.house;
  // The grocery items are the module's own login-free read, not the panel
  // block (the block carries the count and tonight's dinner only).
  const [grocery, setGrocery] = useState<GroceryPanelState | null>(null);
  useEffect(() => {
    let live = true;
    void api.panelGroceryState().then((state) => { if (live) setGrocery(state); }).catch(() => {});
    return () => { live = false; };
  }, [panel]);

  const tapGarage = async () => {
    if (moving) return;
    setMoving(true);
    try {
      await fetch('/api/panel/m/map/house/garage', { method: 'POST' });
      await reload();
    } finally {
      sleep.current = setTimeout(() => setMoving(false), HOUSE_MOVE_SLEEP_MS);
    }
  };

  return (
    <div className="wall-house-pages">
      <WallViewBar door="house" onHome={onHome} pages={HOUSE_PAGES} page={page} onPage={setPage} />
      <div className="wall-view-body wall-house-body" hidden={page !== 'groceries'}>
        <div className="house-groceries-grid">
          <GroceryListCard items={grocery?.items ?? []} dinner={panel.blocks.grocery?.dinner} />
          <BobCard />
        </div>
      </div>
      <div className="wall-view-body wall-house-body" hidden={page !== 'controls'}>
        <div className="house-controls-grid">
          <GarageCard doors={doors} moving={moving} onTap={() => { void tapGarage(); }} />
          <GateCard doors={doors} moving={moving} onTap={() => {}} />
        </div>
      </div>
    </div>
  );
}