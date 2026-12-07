/**
 * The family's face marks, shared by every phone surface (Tim, 2026-12-06).
 *
 * Faces are people, not emoji. One shared read of the member-scoped pensieve
 * people (`/api/m/pensieve/people`) — a route that answers on the LAN and on
 * the public host alike — cached for the app's life; a failed read falls back
 * to glyphs/letters and retries on the next mount. This is deliberately NOT
 * the wall panel's people read (`useWallPerson`), which the public host
 * refuses: marks that resolve there draw letters away from home.
 */
import { useEffect, useState } from 'react';
import { api, type PensievePeople } from '../api.ts';

const faceRead: { promise: Promise<Map<string, string>> | null } = { promise: null };

/** userId → the face URL a parent chose; one read, kept for the app's life. */
export function familyFaces(): Promise<Map<string, string>> {
  if (!faceRead.promise) {
    faceRead.promise = api.pensievePeople()
      .then((page: PensievePeople) =>
        new Map(page.people.flatMap((person) => person.userId ? [[person.userId, person.face] as const] : [])))
      .catch(() => {
        faceRead.promise = null;
        return new Map<string, string>();
      });
  }
  return faceRead.promise;
}

/** The map as component state: empty until the read lands. */
export function useFamilyFaces(): ReadonlyMap<string, string> {
  const [faces, setFaces] = useState<ReadonlyMap<string, string>>(new Map());
  useEffect(() => { void familyFaces().then(setFaces); }, []);
  return faces;
}

/** A person's face in a gold ring (`.tasks-family-face`), or the fallback glyph. */
export function FamilyFace({ id, glyph, faces }: { id: string; glyph: string; faces: ReadonlyMap<string, string> }) {
  const [failed, setFailed] = useState(false), [attempt, setAttempt] = useState(0);
  const src = faces.get(id);
  useEffect(() => { setFailed(false); setAttempt(0); }, [src]);
  // A failed load is not forever: two delayed retries cover a load that raced
  // a server restart, then the glyph stands in (2026-12-06).
  useEffect(() => {
    if (!failed || attempt >= 2) return;
    const timer = setTimeout(() => { setAttempt((was) => was + 1); setFailed(false); }, 15000);
    return () => clearTimeout(timer);
  }, [failed, attempt]);
  if (!src || failed) return <span className="tasks-family-glyph" aria-hidden="true">{glyph}</span>;
  return <img className="tasks-family-face" src={src} alt="" aria-hidden="true" onError={() => setFailed(true)} />;
}
