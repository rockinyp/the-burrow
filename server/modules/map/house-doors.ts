/**
 * THE HOUSE'S DOORS (fork lane, Schmoyer HQ): the garage's Aladdin Connect
 * door and the driveway's gate, as the wall's Controls page draws them
 * (2026-12-05 design, Tim-locked).
 *
 * The garage is the one cover Home Assistant already holds
 * (`cover.garage_first_garage_door`, the Aladdin Connect integration); the
 * gate has no wire-free way in yet (ratgdo not installed), so the wall says
 * so and its button sleeps.
 *
 * - `houseDoorsPanel` is the panel block: the garage's state as the wall
 *   reads it (`open`, `closed`, or moving), or null when the house does not
 *   answer. Nothing is invented: no entity, no door.
 * - `garageToggle` sends the one command the wall owns: `cover.toggle`. The
 *   wall's own ten-second sleep (client side) keeps one command per motion,
 *   and Home Assistant's own command cooldowns stand behind it.
 *
 * No table, no route of its own: the block rides the map module's panel
 * (`index.ts` asks `houseDoorsPanel` on every panel read), and the wall's
 * login-free commands ride the map module's `panelApi` (`/house/...`).
 */

import { audit } from '../../audit.ts';
import type { Actor } from '../../auth.ts';
import type { DB } from '../../db.ts';
import { badRequest, json } from '../../lib/http.ts';
import type { HACommandResult, HAState, HomeAssistantClient } from '../../ha.ts';

/** The wall as an actor, as the map's own commands name it. */
const HOUSE_PANEL_ACTOR = {
  kind: 'agent',
  id: 'panel',
  name: 'Kitchen panel',
  scopes: [],
} as const satisfies Actor;

/** The lane is here (its panel fields ride every panel read). */
export const READY: boolean = true;

/** The garage door the house holds; changeable without a code change. */
export function houseGarageEntity(raw = process.env.BURROW_GARAGE_ENTITY): string {
  const trimmed = raw?.trim();
  return trimmed || 'cover.garage_first_garage_door';
}

/** The gate is wired the day a ratgdo speaks for it; until then it is null. */
export function houseGateEntity(raw = process.env.BURROW_GARAGE_GATE_ENTITY): string | null {
  const trimmed = raw?.trim();
  return trimmed || null;
}

export type GarageDoorState = {
  state: 'open' | 'closed' | 'opening' | 'closing';
  /** When the house last changed it, ISO; the wall's words, not a countdown. */
  at: string | null;
};

/** A garage state as the wall draws it, or null when it is none of the wall's words. */
export function garageStateOf(entity: HAState | undefined): GarageDoorState | null {
  const state = entity?.state;
  if (state === 'open' || state === 'closed' || state === 'opening' || state === 'closing') {
    return { state, at: entity?.last_changed ?? null };
  }
  return null;
}

export type HouseDoors = {
  garage: GarageDoorState | null;
  /** Null while the gate has no wire-free way in; the wall says so in its own words. */
  gate: GarageDoorState | null;
};

/** The panel block: both doors as the house holds them, or as it does not. */
export function houseDoorsPanel(client: HomeAssistantClient | undefined): HouseDoors {
  const garageEntity = houseGarageEntity();
  const gateEntity = houseGateEntity();
  return {
    garage: garageStateOf(client?.getState(garageEntity)),
    gate: gateEntity ? garageStateOf(client?.getState(gateEntity)) : null,
  };
}

/** The wall's one garage command: toggle. The house answers what it did. */
export async function garageToggle(
  client: HomeAssistantClient,
  actor: string,
): Promise<HACommandResult> {
  const entityId = houseGarageEntity();
  return client.callService(actor, entityId, 'cover', 'toggle');
}

/**
 * The map module's `panelApi` branches for the wall's house doors. Mounted
 * under `/api/panel/m/map/house`:
 *
 * - `GET /state` — the doors as the panel block reads them.
 * - `POST /garage` — toggle the garage door. LAN only, like every command
 *   the wall owns.
 */
export async function houseDoorsPanelApi(
  ctx: { db: DB; method: string; subPath: string; ip?: string },
  deps: {
    client: () => Promise<HomeAssistantClient | undefined>;
    current: () => HomeAssistantClient | undefined;
    inNets: (ip: string, nets: string) => boolean;
    wallNets: () => string | undefined;
  },
): Promise<Response | null> {
  if (ctx.subPath !== '/house/state' && ctx.subPath !== '/house/garage') return null;

  const client = await (async () => {
    try { return await deps.client(); } catch { return deps.current(); }
  })();
  if (!client) throw badRequest('The house is not connected.');

  if (ctx.method === 'GET' && ctx.subPath === '/house/state') {
    return json(houseDoorsPanel(client));
  }

  if (ctx.method === 'POST' && ctx.subPath === '/house/garage') {
    const nets = deps.wallNets() ?? '127.0.0.1,::1';
    if (!deps.inNets(ctx.ip || '127.0.0.1', nets)) throw badRequest('The wall cannot reach the house from there.');
    const result = await garageToggle(client, 'panel');
    audit(ctx.db, HOUSE_PANEL_ACTOR, 'map.house.garage.toggle', houseGarageEntity(), { ...result });
    return json({ ...result, doors: houseDoorsPanel(client) });
  }

  return null;
}