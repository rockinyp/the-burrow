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
import { api, type GroceryChoice, type GroceryPanelState, type HouseDoors } from '../../api.ts';
import { usePatButton, PatButtonView } from '../pat/Pat.tsx';
import { useWallPeople } from '../people/faces.tsx';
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

export function GroceryListCard({ items, removed, onRemove, onClear, clearing, people }: {
  items: readonly { id: string; name: string; qty_note: string | null; who?: string | null; created_at?: string | null; image?: string | null }[];
  removed: ReadonlySet<string>;
  onRemove: (id: string) => void;
  onClear: () => void;
  clearing: boolean;
  people: readonly { id: string; name: string; names: string[]; face: string | null }[];
}) {
  const [confirmClear, setConfirmClear] = useState(false);
  // The ✕ asks first (Tim, 2026-12-06): the Kroger cart itself keeps the item,
  // so taking it off the list is a word to the family, not a whim.
  const [confirming, setConfirming] = useState<string | null>(null);
  // The asker's face, as the agreed design draws it: the row's right side
  // carries their photo (or their letter), their name, and when they asked.
  const faceFor = (who: string | null | undefined) => {
    if (!who) return null;
    const low = who.toLowerCase();
    return people.find(
      (p) => p.name.toLowerCase() === low || p.names.some((n) => n.toLowerCase() === low),
    ) ?? null;
  };
  return (
    <section className="house-card house-groceries" aria-label="This week's cart">
      <h2>This Week&rsquo;s Cart</h2>
      {/* Rows shrink as the list grows (Tim, 2026-12-06): the list never
          scrolls — a long week makes smaller rows, not a taller card. */}
      <div className={`house-list${items.length > 18 ? ' is-huge' : items.length > 12 ? ' is-lots' : items.length > 6 ? ' is-many' : ''}`}>
        {items.length === 0
          ? <p className="house-empty">Nothing has been asked for yet this week. Say it to Bob and it lands here.</p>
          : items.map((item) => {
            const isRemoved = removed.has(item.id);
            const when = item.created_at
              ? new Date(item.created_at).toLocaleString('en-US', { weekday: 'short', hour: 'numeric', minute: '2-digit' })
              : null;
            const asker = faceFor(item.who);
            return (
              <div className={`house-row${isRemoved ? ' is-removed' : ''}`} key={item.id}>
                {item.image
                  ? <img className="house-item-image" src={item.image} alt="" loading="lazy" />
                  : <span className="house-jar" aria-hidden="true">▣</span>}
                <span className="house-item">
                  {item.name}{item.qty_note ? <small> · {item.qty_note}</small> : null}
                </span>
                <span className="house-row-right">
                  {/* The asker's face alone carries who asked (Tim, 2026-12-06);
                      the name is noise next to a face the family knows. */}
                  <span className="house-who">
                    <span className="house-who-face" aria-label={asker?.name ?? item.who ?? 'someone'} role="img">
                      {asker?.face
                        ? <img src={asker.face} alt="" loading="lazy" />
                        : (item.who ?? '?').slice(0, 1).toLocaleUpperCase('en-US')}
                    </span>
                    <span className="house-who-words">
                      {isRemoved ? 'take it out of the Kroger app' : when}
                    </span>
                  </span>
                  {!isRemoved && (
                    <button type="button" className="house-remove" aria-label={`Take ${item.name} off the list`}
                      onClick={() => { setConfirming(item.id); setConfirmClear(false); }}>✕</button>
                  )}
                </span>
              </div>
            );
          })}
      </div>
      {/* The ✕ asks first, as a pop-over over the list (Tim, 2026-12-06): the
          product's own picture rides along so the asker confirms the right box,
          and the rows stay as tall as they were. */}
      {confirming && (() => {
        const item = items.find((i) => i.id === confirming);
        if (!item) return null;
        return (
          <div className="house-pop" role="alertdialog" aria-label={`Remove ${item.name} from the list?`}>
            <div className="house-pop-box">
              {item.image
                ? <img className="house-pop-image" src={item.image} alt="" />
                : <span className="house-pop-image house-jar" aria-hidden="true">▣</span>}
              <p className="house-pop-ask">Remove this item from the list?</p>
              <p className="house-pop-sub">
                It&rsquo;s already been added to the Kroger cart, so remove it only if it&rsquo;s
                already been purchased or removed from the Kroger cart.
              </p>
              <div className="house-pop-buttons">
                <button type="button" className="house-remove-yes"
                  onClick={() => { const id = confirming; setConfirming(null); onRemove(id); }}>
                  Yes, remove it
                </button>
                <button type="button" className="house-remove-no"
                  onClick={() => { setConfirming(null); }}>
                  Keep it
                </button>
              </div>
            </div>
          </div>
        );
      })()}
      {items.length > 0 && (
        /* Clearing is the same ask, said for the whole list (Tim, 2026-12-06). */
        confirmClear ? (
          <div className="house-pop" role="alertdialog" aria-label="Clear the whole list?">
            <div className="house-pop-box">
              <p className="house-pop-ask">Clear the whole list?</p>
              <p className="house-pop-sub">
                Every item here is already in the Kroger cart, so clear the list only
                if the week&rsquo;s cart has been purchased or emptied in the Kroger app.
              </p>
              <div className="house-pop-buttons">
                <button type="button" className="house-remove-yes" disabled={clearing}
                  onClick={() => { setConfirmClear(false); onClear(); }}>
                  Yes, clear the list
                </button>
                <button type="button" className="house-remove-no"
                  onClick={() => { setConfirmClear(false); }}>
                  Keep the list
                </button>
              </div>
            </div>
          </div>
        ) : (
          <button type="button" className="house-clear"
            onClick={() => { setConfirming(null); setConfirmClear(true); }}>Clear the list</button>
        )
      )}
    </section>
  );
}

export function BobCard({ people, speaker, onSpeaker, common }: {
  people: readonly { id: string; name: string; names: string[]; face: string | null }[];
  speaker?: string;
  onSpeaker: (name: string) => Promise<void> | void;
  /** Commonly asked items, the agreed design's short sheet under the door.
      Empty for now — the wall has not learned what the family asks for yet. */
  common?: readonly string[];
}) {
  const { state, toggle } = usePatButton();
  // Tim's flow (2026-12-06): tap Ask Bob, pick your face, then Bob listens —
  // one decision at the door, and the wall remembers the asker.
  const [picking, setPicking] = useState(false);
  const pick = async (name: string) => {
    setPicking(false);
    await onSpeaker(name);
    toggle();
  };
  return (
    <section className="house-card house-bob-card" aria-label="Ask Bob">
      {picking ? (
        <div className="house-picker" role="dialog" aria-label="Who's asking Bob?">
          <p className="house-picker-words">Who&rsquo;s asking?</p>
          <div className="house-faces">
            {people.map((person) => (
              <button type="button" key={person.id}
                className={`house-face${speaker === person.name ? ' is-speaking' : ''}`}
                aria-label={`${person.name} is asking`}
                onClick={() => { void pick(person.name); }}>
                <span className="house-who-face is-big" aria-hidden="true">
                  {person.face
                    ? <img src={person.face} alt="" loading="lazy" />
                    : person.name.slice(0, 1).toLocaleUpperCase('en-US')}
                </span>
                <small>{person.name}</small>
              </button>
            ))}
          </div>
          {/* Faces only (Tim, 2026-12-06): the old "Just listen" text skip is
              gone — a face is always picked. This ✕ just closes the door. */}
          <button type="button" className="house-picker-skip"
            aria-label="Close without asking"
            onClick={() => { setPicking(false); }}>
            ✕
          </button>
        </div>
      ) : (
        <>
          <PatButtonView state={state} onTap={() => { setPicking(true); }} label="Ask Bob" readyLine="to go to Kroger" />
          <div className="house-common" aria-label="Commonly asked">
            <h3>Commonly asked</h3>
            {(common ?? []).length === 0
              ? <p className="house-common-empty">Nothing yet — what the family asks for will gather here.</p>
              : <ul>{(common ?? []).map((thing) => <li key={thing}>{thing}</li>)}</ul>}
          </div>
        </>
      )}
    </section>
  );
}

/** Bob's held question, kept on the wall (Tim, 2026-12-06): when his Kroger
 *  lane can't match a remembered item, the Groceries page shows every option
 *  — picture, brand, size, price — until the ask is answered. It does not
 *  scroll away with his voice card: the strip stays, the family answers by
 *  voice, and his add (or this ✕) clears it. */
export function BobPickCard({ choice, onDismiss, onPick, pending }: {
  choice: GroceryChoice;
  onDismiss: () => void;
  onPick: (upc: string) => void;
  /** The upc currently being added by a tap, so its tile shows the wait. */
  pending?: string | null;
}) {
  return (
    <section className="house-card house-pick" aria-label="Bob needs a pick">
      <h2>Bob needs a pick</h2>
      <p className="house-pick-words">
        Which <strong>{choice.name}</strong> should go in the cart? Tap one, or tell Bob.
      </p>
      <div className="house-pick-options">
        {choice.candidates.map((cand, index) => (
          <button type="button" className="house-pick-option" key={cand.upc}
            disabled={pending != null}
            aria-label={[cand.brand, cand.description, cand.size, cand.price != null ? `$${cand.price}` : null]
              .filter(Boolean).join(' · ')}
            onClick={() => { onPick(cand.upc); }}>
            <span className="house-pick-frame" aria-hidden="true">
              {cand.image
                ? <img src={cand.image} alt="" loading="lazy" />
                : cand.brand?.slice(0, 1) ?? '?'}
            </span>
            <div className="house-pick-words-col">
              <strong>{index + 1}. {cand.brand || cand.description || 'this one'}</strong>
              {cand.description && cand.brand && <small>{cand.description}</small>}
              {(cand.size || cand.price != null) && (
                <small>
                  {[cand.size, cand.price != null ? `$${cand.price}` : null].filter(Boolean).join(' · ')}
                  {cand.stock === 'OUT_OF_STOCK' ? ' · out of stock' : ''}
                </small>
              )}
              {pending === cand.upc && <small className="house-pick-adding">adding…</small>}
            </div>
          </button>
        ))}
      </div>
      <button type="button" className="house-pick-dismiss" onClick={onDismiss}>
        Never mind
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
  // The family with their chosen faces — the same photos the wall's people
  // system draws everywhere else (faces.tsx, lane C).
  const people = useWallPeople();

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

  // Who's talking: the wall remembers the last tapped face, and Bob's lane
  // reads it so his adds carry the asker's name (Tim, 2026-12-06).
  const setSpeaker = async (name: string) => {
    await fetch('/api/panel/m/grocery/speaker', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name }),
    }).catch(() => {});
    readGrocery();
  };

  // Bob's held question (Tim, 2026-12-06): while a pick waits, the page keeps
  // asking the house, so the strip clears itself the moment his follow-up add
  // lands — no panel reload needed for the family to see the ask is answered.
  useEffect(() => {
    if (!grocery?.choice) return;
    const timer = setInterval(() => { void api.panelGroceryState().then(setGrocery).catch(() => {}); }, 5_000);
    return () => clearInterval(timer);
  }, [grocery?.choice?.at]);

  const dismissChoice = async () => {
    await fetch('/api/panel/m/grocery/choice', { method: 'DELETE' }).catch(() => {});
    readGrocery();
  };

  // A tap on one of Bob's options: the wall hands the upc to the house, the
  // house asks Bob's resolver to add it, and the strip comes down when the
  // add lands (Tim, 2026-12-06 — kids will tap before they talk).
  const [picking, setPicking] = useState<string | null>(null);
  const pickOption = async (upc: string) => {
    setPicking(upc);
    try {
      await fetch('/api/panel/m/grocery/choice/pick', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ upc }),
      });
    } catch { /* the strip keeps waiting; the voice lane still works */ }
    setPicking(null);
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
      // A refused command must wake the button at once: the house never moves
      // the door, so no poll would ever report the arrival the wake waits
      // for — the heading would stick until the safety wake (2026-12-06,
      // the silent not_allowed refusal).
      const res = await fetch('/api/panel/m/map/house/garage', { method: 'POST' });
      const answer = await res.json() as { ok?: boolean } | null;
      if (!answer?.ok) setPending(null);
    } catch { setPending(null); /* the polls tell the truth either way */ }
    void api.panelHouseDoors().then((heard) => setDoors(heard)).catch(() => {});
    await reload();
  };

  return (
    <div className="wall-house-pages">
      <WallViewBar door="house" onHome={onHome} pages={HOUSE_PAGES} page={page} onPage={setPage} />
      <div className="wall-view-body wall-house-body" hidden={page !== 'groceries'}>
        <div className="house-groceries-grid">
          {grocery?.choice && (
            <div className="house-pick-span">
              <BobPickCard choice={grocery.choice} onDismiss={() => { void dismissChoice(); }}
                onPick={(upc) => { void pickOption(upc); }} pending={picking} />
            </div>
          )}
          <GroceryListCard items={grocery?.items ?? []} removed={removed} people={people}
            onRemove={(id) => { void removeItem(id); }} onClear={() => { void clearList(); }} clearing={clearing} />
          <BobCard people={people} speaker={grocery?.speaker}
            onSpeaker={(name) => setSpeaker(name)} />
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