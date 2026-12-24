// Map pictures for a browser that cannot reach OpenStreetMap: some networks do
// not resolve its address. The pages ask OpenStreetMap first and come here only
// after that fails.
//
//   GET /tiles/:zoom/:x/:y.png
//
// Public, like the place pages. It is no open relay: only tiles of the area
// around the checked places, at most 24 at once, each kept for a day.

export const prefix = '/tiles';
const AREA = { south: 10.2, north: 11.4, west: 106.2, east: 107.3 };
const EDGE = 3; // a wide map shows a few tiles beside the area
const KEEP_MS = 24 * 60 * 60_000;
const MAX_KEPT = 400;
const MAX_AT_ONCE = 24; // one map needs up to about 15
const TIMEOUT_MS = 5_000;

const problem = (status, type, detail) => ({ status, headers: { 'content-type': 'application/problem+json' }, body: { status, type, detail } });
const column = (lon, size) => Math.floor(((lon + 180) / 360) * size);
const row = (lat, size) => { const angle = (lat * Math.PI) / 180; return Math.floor(((1 - Math.log(Math.tan(angle) + 1 / Math.cos(angle)) / Math.PI) / 2) * size); };

export function inArea(zoom, x, y) {
  const size = 2 ** zoom;
  return zoom >= 7 && zoom <= 17 && x >= column(AREA.west, size) - EDGE && x <= column(AREA.east, size) + EDGE && y >= row(AREA.north, size) - EDGE && y <= row(AREA.south, size) + EDGE;
}

export function createFeature({ fetchImpl = fetch, now = Date.now } = {}) {
  const kept = new Map();
  const loading = new Map();

  async function load(key) {
    const response = await fetchImpl(`https://tile.openstreetmap.org/${key}.png`, { headers: { 'user-agent': 'AITravelPlanner/1.0 (student project)' }, signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!response.ok || !response.headers.get('content-type')?.startsWith('image/png')) throw new Error('No map picture.');
    const picture = Buffer.from(await response.arrayBuffer());
    kept.delete(key);
    kept.set(key, { picture, until: now() + KEEP_MS });
    if (kept.size > MAX_KEPT) kept.delete(kept.keys().next().value);
    return picture;
  }

  return {
    async handle({ method, path }) {
      const [, zoom, x, y] = /^\/tiles\/(\d{1,2})\/(\d{1,6})\/(\d{1,6})\.png$/.exec(path) ?? [];
      if (method !== 'GET' || !zoom || !inArea(Number(zoom), Number(x), Number(y))) return problem(404, 'tile-not-found', 'No map picture here.');
      const key = `${Number(zoom)}/${Number(x)}/${Number(y)}`;
      const found = kept.get(key);
      let picture = found?.until > now() ? found.picture : null;
      if (!picture) {
        if (!loading.has(key)) {
          if (loading.size >= MAX_AT_ONCE) return problem(503, 'map-busy', 'The map is busy. Try again.');
          loading.set(key, load(key).finally(() => loading.delete(key)));
        }
        try { picture = await loading.get(key); } catch { return problem(502, 'map-unavailable', 'The map picture could not be loaded.'); }
      }
      return { status: 200, headers: { 'content-type': 'image/png', 'cache-control': 'public, max-age=604800' }, body: picture };
    }
  };
}
