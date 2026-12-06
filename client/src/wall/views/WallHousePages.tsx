/**
 * THE HOUSE, AS TWO PAGES (Schmoyer HQ fork, 2026-12-05): Groceries first
 * (the family's list and Bob), Controls second (the garage door and the
 * driveway gate). The same bar FAMILY carries, so a page is one tap away and
 * neither page scrolls (ISC-2).
 *
 * The drawings carry their state in themselves and MOVE between them, and a
 * button sleeps exactly as long as the door does: the wall polls the house
 * while it reads opening or closing, and the button wakes the moment the
 * house says the door has come to rest — no counted seconds (Tim's rule,
 * 2026-12-05).
 */
import { useEffect, useState } from 'react';
import { api, type GroceryPanelState, type HouseDoors } from '../../api.ts';
import { usePat } from '../pat/Pat.tsx';
import { WallViewBar, type WallPage } from './WallViewBar.tsx';
import { GarageDrawing, GateDrawing, type DoorPhase } from '../house/drawings.tsx';
import type { WallPanel } from '../contract.ts';
import '../house/wall-house.css';

export const HOUSE_PAGES: readonly WallPage[] = [
  { id: 'groceries', label: 'Groceries' },
  { id: 'controls', label: 'Controls' },
];

/** While a door moves, the wall asks the house this often. */
export const HOUSE_MOVING_POLL_MS = 2_000;

const DOOR_WORDS: Record<string, string> = {
  open: 'OPEN',
  closed: 'CLOSED',
  opening: 'OPENING',
  closing: 'CLOSING',
};

function moving(state: string | undefined): boolean {
  return state === 'opening' || state === 'closing';
}

export function GarageCard({ doors, busy, onTap }: { doors: HouseDoors | null | undefined; busy: boolean; onTap: () => void }) {
  const garage = doors?.garage ?? null;
  const phase = (garage?.state ?? 'closed') as DoorPhase;
  return (
    <section className="house-card" aria-label="The garage door">
      <h2>The Garage Door</h2>
      <p className="house-status">
        {garage
          ? <><span className="house-dot" /> <strong>{DOOR_WORDS[garage.state] ?? garage.state}</strong></>
          : <><span className="house-dot is-hollow" /> <strong>NOT ANSWERING</strong></>}
      </p>
      <div className="house-drawing-frame"><GarageDrawing phase={phase} /></div>
      <button type="button" className="house-action" disabled={!garage || busy} onClick={onTap}>
        {busy
          ? (garage!.state === 'opening' ? 'Now opening ↑' : 'Now closing ↓')
          : !garage
            ? 'The house is not answering'
            : garage.state === 'open' ? 'Tap to close' : 'Tap to open'}
      </button>
    </section>
  );
}

export function GateCard({ doors, onTap }: { doors: HouseDoors | null | undefined; onTap: () => void }) {
  const gate = doors?.gate ?? null;
  const busy = moving(gate?.state);
  const open = gate?.state === 'open' || gate?.state === 'opening';
  return (
    <section className="house-card" aria-label="The driveway gate">
      <h2>The Driveway Gate</h2>
      <p className="house-status">
        {gate
          ? <><span className="house-dot" /> <strong>{DOOR_WORDS[gate.state] ?? gate.state}</strong></>
          : <><span className="house-dot is-hollow" /> <strong>NOT WIRED YET</strong></>}
      </p>
      <div className="house-drawing-frame"><GateDrawing open={Boolean(open)} /></div>
      <button type="button" className="house-action is-asleep" disabled={!gate || busy} onClick={onTap}>
        {busy
          ? (gate!.state === 'opening' ? 'Now opening ↑' : 'Now closing ↓')
          : !gate
            ? 'Tap to open'
            : gate.state === 'open' ? 'Tap to close' : 'Tap to open'}
      </button>
    </section>
  );
}

export function GroceryListCard({ items, removed, onRemove, onClear, clearing }: {
  items: readonly { id: string; name: string; qty_note: string | null; who?: string | null; created_at?: string | null }[];
  removed: ReadonlySet<string>;
  onRemove: (id: string) => void;
  onClear: () => void;
  clearing: boolean;
}) {
  const [confirmClear, setConfirmClear] = useState(false);
  return (
    <section className="house-card house-groceries" aria-label="This week's cart">
      <h2>This Week&rsquo;s Cart</h2>
      <div className="house-list">
        {items.length === 0
          ? <p className="house-empty">Nothing has been asked for yet this week. Say it to Bob and it lands here.</p>
          : items.map((item) => {
            const isRemoved = removed.has(item.id);
            const when = item.created_at
              ? new Date(item.created_at).toLocaleString('en-US', { weekday: 'short', hour: 'numeric', minute: '2-digit' })
              : null;
            return (
              <div className={`house-row${isRemoved ? ' is-removed' : ''}`} key={item.id}>
                <span className="house-jar" aria-hidden="true">▣</span>
                <span className="house-item">
                  {item.name}{item.qty_note ? <small> · {item.qty_note}</small> : null}
                  <small className="house-who">
                    {isRemoved
                      ? 'take it out of the Kroger app'
                      : [item.who ?? 'someone', when].filter(Boolean).join(' · ')}
                  </small>
                </span>
                {!isRemoved && (
                  <button type="button" className="house-remove" aria-label={`Take ${item.name} off the list`}
                    onClick={() => { onRemove(item.id); }}>✕</button>
                )}
              </div>
            );
          })}
      </div>
      {items.length > 0 && (
        confirmClear
          ? <div className="house-clear-confirm">
              <span>Clear the whole list?</span>
              <button type="button" className="house-clear-yes" disabled={clearing}
                onClick={() => { setConfirmClear(false); onClear(); }}>Yes, clear it</button>
              <button type="button" className="house-clear-no" onClick={() => setConfirmClear(false)}>Not yet</button>
            </div>
          : <button type="button" className="house-clear" onClick={() => setConfirmClear(true)}>Clear the list</button>
      )}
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
    </section>
  );
}

export function WallHousePages({ panel, reload, onHome }: {
  panel: WallPanel;
  reload: () => Promise<void>;
  onHome: () => void;
}) {
  const [page, setPage] = useState('groceries');

  // The doors as the wall last heard them, and where a tapped door is on its
  // way to. The house says `opening`/`closing` only while a door truly moves,
  // and its answers race the tap: the answer that lands the tap's change
  // carries the state from before it. So the tap names where the door is
  // headed itself, and the wall keeps asking the house until it says the
  // door has arrived there — then, and only then, the button wakes.
  const [doors, setDoors] = useState<HouseDoors | null>(null);
  const [pending, setPending] = useState<'open' | 'closed' | null>(null);
  const heard = doors ?? panel.blocks.map?.house ?? null;
  // While a door is on its way, the wall shows where the tap sent it — an
  // answer carrying the state from before the move never flips the drawing
  // back mid-travel.
  const shownDoors = pending !== null && heard
    ? { ...heard, garage: { ...(heard.garage ?? { state: 'closed' as const, at: null }), state: pending === 'open' ? ('opening' as const) : ('closing' as const) } }
    : heard;
  const garage = shownDoors?.garage ?? null;
  const busy = pending !== null || moving(garage?.state);

  useEffect(() => {
    let live = true;
    const read = () => void api.panelHouseDoors()
      .then((next) => {
        if (!live) return;
        setDoors(next);
        // The button wakes only when the door has arrived where the tap
        // sent it — an answer carrying the state from before the move
        // (the race the tap named the heading for) keeps it asleep.
        if (pending !== null && next.garage?.state === pending) setPending(null);
      })
      .catch(() => {});
    read();
    const timer = busy ? setInterval(read, HOUSE_MOVING_POLL_MS) : null;
    return () => { live = false; if (timer) clearInterval(timer); };
  }, [busy, pending, panel]);

  // A door that never arrives would sleep the button forever: after a
  // safety minute and a half, it wakes whatever the house said.
  useEffect(() => {
    if (pending === null) return;
    const timer = setTimeout(() => setPending(null), 90_000);
    return () => clearTimeout(timer);
  }, [pending]);

  const [grocery, setGrocery] = useState<GroceryPanelState | null>(null);
  const [removed, setRemoved] = useState<ReadonlySet<string>>(new Set());
  const [clearing, setClearing] = useState(false);
  const readGrocery = () =>
    void api.panelGroceryState().then((state) => setGrocery(state)).catch(() => {});
  useEffect(() => {
    readGrocery();
    // The panel reload alone re-reads the list; the wall asks on its own.
  }, [panel]);

  // Taking one item off: the row resolves on the server, and stays on the
  // screen in red — the Kroger cart itself keeps it, so someone has to take
  // it out in the app (Dana trims at checkout).
  const removeItem = async (id: string) => {
    setRemoved((was) => new Set([...was, id]));
    await fetch(`/api/panel/m/grocery/items/${encodeURIComponent(id)}`, { method: 'DELETE' }).catch(() => {});
    readGrocery();
  };

  const clearList = async () => {
    setClearing(true);
    await fetch('/api/panel/m/grocery/clear', { method: 'POST' }).catch(() => {});
    setRemoved(new Set());
    setClearing(false);
    readGrocery();
  };

  const tapGarage = async () => {
    if (busy || !garage) return;
    // The tap names where the door is headed before the house can: the
    // button sleeps and the drawing starts at once, and the polls above
    // hold it until the door arrives (a safety minute, then it wakes anyway).
    setPending(garage.state === 'open' ? 'closed' : 'open');
    setDoors({
      garage: { state: garage.state === 'open' ? 'closing' : 'opening', at: new Date().toISOString() },
      gate: shownDoors?.gate ?? null,
    });
    try {
      await fetch('/api/panel/m/map/house/garage', { method: 'POST' });
    } catch { /* the polls tell the truth either way */ }
    void api.panelHouseDoors().then((heard) => setDoors(heard)).catch(() => {});
    await reload();
  };

  return (
    <div className="wall-house-pages">
      <WallViewBar door="house" onHome={onHome} pages={HOUSE_PAGES} page={page} onPage={setPage} />
      <div className="wall-view-body wall-house-body" hidden={page !== 'groceries'}>
        <div className="house-groceries-grid">
          <GroceryListCard items={grocery?.items ?? []} removed={removed}
            onRemove={(id) => { void removeItem(id); }} onClear={() => { void clearList(); }} clearing={clearing} />
          <BobCard />
        </div>
      </div>
      <div className="wall-view-body wall-house-body" hidden={page !== 'controls'}>
        <div className="house-controls-grid">
          <GarageCard doors={shownDoors} busy={busy} onTap={() => { void tapGarage(); }} />
          <GateCard doors={shownDoors} onTap={() => {}} />
        </div>
      </div>
    </div>
  );
}