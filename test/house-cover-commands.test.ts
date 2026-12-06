import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * The garage's cover commands are the wall's one physical control. The music
 * Emby lane (commit 4568697, 2026-12-06) rebuilt server/ha.ts against an
 * older base and silently dropped the fork's cover entry: the toggle answered
 * not_allowed, the real door never moved, and the wall stuck on "closing"
 * until its safety wake. This pin makes that clobber loud.
 */
const HA_SOURCE = readFileSync(join(import.meta.dir, '..', 'server', 'ha.ts'), 'utf8');

test("the house keeps the fork's cover commands allowed", () => {
  const line = /^\s*\['cover', new Set\(\[([^\]]*)\]\)\],?$/m.exec(HA_SOURCE);
  expect(line).not.toBeNull();
  const services = line![1]!;
  for (const service of ['open_cover', 'close_cover', 'stop_cover', 'toggle']) {
    expect(services).toContain(`'${service}'`);
  }
});
