// PATCH B (generic, provider-keyed) — drafted 2026-12-05, NOT yet applied.
// Target: server/lib/music-identity.ts on the Mini (branch schmoyer-hq).
// Design: identity accepts the CONFIGURED provider's URI form, so switching
// Emby -> YouTube Music later is a provider env flip, not a re-patch.

export function musicIdType(id: unknown): 'track' | 'album' | 'artist' | 'playlist' | null {
  if (typeof id !== 'string') return null;
  const spotify = /^spotify:(track|album|artist|playlist):[A-Za-z0-9]{22}$/.exec(id);
  if (spotify) return spotify[1] as 'track' | 'album' | 'artist' | 'playlist';
  const library = /^library:\/\/playlist\/([1-9][0-9]{0,15})$/.exec(id);
  if (library && Number.isSafeInteger(Number(library[1]))) return 'playlist';
  // Music Assistant library items, e.g. library://track/2760 (HA search and
  // get_library return these). Any library item is a playable identity.
  const maLibrary = /^library:\/\/(track|album|artist|playlist)\/([A-Za-z0-9_-]{1,128})$/.exec(id);
  if (maLibrary) return maLibrary[1] as 'track' | 'album' | 'artist' | 'playlist';
  // Music Assistant provider URIs, e.g. emby--3d5MxPZh://track/6549288.
  // The provider prefix comes from BURROW_MUSIC_ASSISTANT_PROVIDER, never hardcoded.
  const provider = (process.env.BURROW_MUSIC_ASSISTANT_PROVIDER ?? '').trim();
  if (provider && id.startsWith(`${provider}://`)) {
    const m = /^(track|album|artist|playlist)\/([A-Za-z0-9_-]{1,128})$/.exec(id.slice(provider.length + 3));
    if (m) return m[1] as 'track' | 'album' | 'artist' | 'playlist';
  }
  return null;
}

export function normalizeMusicId(uri: unknown, provider = process.env.BURROW_MUSIC_ASSISTANT_PROVIDER ?? 'spotify--sample'): string | null {
  if (musicIdType(uri)) return uri as string;
  if (typeof uri !== 'string') return null;
  const match = /^([^:]+):\/\/(track|album|artist|playlist)\/([A-Za-z0-9]{22})$/.exec(uri);
  return match && match[1] === provider ? `spotify:${match[2]}:${match[3]}` : null;
}

export function musicArtwork(url: unknown): string | null {
  if (typeof url !== 'string') return null;
  // Spotify CDN artwork stays allowed (unchanged upstream form).
  if (/^https:\/\/(?:(?:i|mosaic)\.scdn\.co|(?:pickasso|image-cdn-ak)\.spotifycdn\.com)\/[A-Za-z0-9/_-]+$/.test(url)) return url;
  // Music Assistant imageproxy artwork, e.g.
  // http://192.168.1.100:8095/imageproxy/<sha>?size=0 — only the configured
  // MA server host, only the /imageproxy path.
  const base = (process.env.BURROW_MUSIC_ASSISTANT_URL ?? '').trim();
  if (!base) return null;
  let host: string | null = null;
  try { host = new URL(base).hostname; } catch { return null; }
  try {
    const u = new URL(url);
    if (u.hostname !== host) return null;
    if (!/^\/imageproxy\/[A-Za-z0-9_-]{1,256}$/.test(u.pathname)) return null;
    if (u.hash) return null;
    for (const [k] of u.searchParams) if (!['size', 'format'].includes(k)) return null;
    return url;
  } catch { return null; }
}