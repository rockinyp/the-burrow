/**
 * THE HOUSE'S DOORS ON THE PHONE (Schmoyer HQ fork, 2026-12-06): the garage
 * and the driveway gate, as the wall's Controls page draws them, riding the
 * portal's own m-routes (`/api/m/map/house-doors`) so they answer away from
 * the LAN too — the wall's panel reads are kitchen-only by design.
 *
 * The drawings are the wall's own (wall/house/drawings.tsx); a button sleeps
 * exactly as long as the door does: while the house reads opening or closing
 * this asks every two seconds, and the button wakes the moment the door comes
 * to rest (Tim's rule, 2026-12-05). The garage's toggle is a parent's on the
 * phone — the server says so; kids see the state, not the button.
 */
import { useEffect, useRef, useState } from 'react';
import { api, type HouseDoors } from '../api.ts';
import { GarageDrawing, GateDrawing, type DoorPhase } from '../wall/house/drawings.tsx';
import './map-house-doors.css';

const MOVING_POLL_MS = 2_000;
const DOOR_WORDS: Record<string, string> = { open: 'OPEN', closed: 'CLOSED', opening: 'OPENING', closing: 'CLOSING' };

function moving(state: string | undefined): boolean {
  return state === 'opening' || state === 'closing';
}

export function MapHouseDoors() {
  const [doors, setDoors] = useState<HouseDoors | null>(null);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const mounted = useRef(false);

  const load = async () => {
    try {
      const value = await api.mapHouseDoors();
      if (mounted.current) { setDoors(value); setProblem(''); }
    } catch (error) {
      if (mounted.current) setProblem(error instanceof Error ? error.message : 'The house is not answering.');
    }
  };

  useEffect(() => {
    mounted.current = true;
    void load();
    // Poll only while a door is in motion (and on return to the tab).
    const timer = setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      if (moving(doors?.garage?.state) || moving(doors?.gate?.state)) void load();
    }, MOVING_POLL_MS);
    const visible = () => { if (document.visibilityState === 'visible') void load(); };
    document.addEventListener('visibilitychange', visible);
    return () => { mounted.current = false; clearInterval(timer); document.removeEventListener('visibilitychange', visible); };
  }, [doors?.garage?.state, doors?.gate?.state]);

  const toggleGarage = async () => {
    if (busy) return;
    setBusy(true); setNotice('');
    try {
      const result = await api.mapGarageToggle();
      if (mounted.current) {
        setDoors(result.doors ?? null);
        if (result.state && result.state !== 'open' && result.state !== 'closed') setNotice('Watch the door — it is moving.');
      }
    } catch (error) {
      if (mounted.current) setNotice(error instanceof Error ? error.message : 'The house did not take the command.');
    } finally {
      if (mounted.current) setBusy(false);
    }
  };

  const garage = doors?.garage ?? null;
  const gate = doors?.gate ?? null;
  const garageBusy = busy || moving(garage?.state);

  return (
    <section className="map-doors" aria-label="The house's doors">
      <div className="map-doors-card" aria-label="The garage door">
        <h2 className="map-doors-title">Garage</h2>
        <p className="map-doors-status">
          {garage
            ? <><span className="map-doors-dot" /> <strong>{DOOR_WORDS[garage.state] ?? garage.state}</strong></>
            : <><span className="map-doors-dot is-hollow" /> <strong>NOT ANSWERING</strong></>}
        </p>
        <div className="map-doors-frame"><GarageDrawing phase={(garage?.state ?? 'closed') as DoorPhase} /></div>
        <button type="button" className="btn map-doors-action" disabled={!garage || garageBusy} onClick={() => void toggleGarage()}>
          {garageBusy
            ? (garage?.state === 'opening' ? 'Now opening ↑' : garage?.state === 'closing' ? 'Now closing ↓' : 'Asking the house…')
            : !garage ? 'The house is not answering'
              : garage.state === 'open' ? 'Tap to close' : 'Tap to open'}
        </button>
      </div>
      <div className="map-doors-card" aria-label="The driveway gate">
        <h2 className="map-doors-title">Gate</h2>
        <p className="map-doors-status">
          {gate
            ? <><span className="map-doors-dot" /> <strong>{DOOR_WORDS[gate.state] ?? gate.state}</strong></>
            : <><span className="map-doors-dot is-hollow" /> <strong>NOT WIRED YET</strong></>}
        </p>
        <div className="map-doors-frame"><GateDrawing open={gate?.state === 'open' || gate?.state === 'opening'} /></div>
        <button type="button" className="btn map-doors-action" disabled>
          {gate ? (gate.state === 'open' ? 'Tap to close' : 'Tap to open') : 'Ask Dad to wire the gate'}
        </button>
      </div>
      {problem ? <p className="map-doors-problem" role="status">{problem}</p> : null}
      {notice ? <p className="map-doors-problem" role="status">{notice}</p> : null}
    </section>
  );
}
