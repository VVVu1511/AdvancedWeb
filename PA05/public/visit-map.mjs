// A map of several places from OpenStreetMap tiles, with one numbered pin for
// each. No map library: layoutMap() is plain arithmetic, so tests can check it.
import { MAP_MISSING, mapTile } from './map-tile.mjs';
import { el } from './page-session.mjs';

const TILE = 256;
const MAX_ZOOM = 16;
const MARGIN = 28;
const project = ({ lat, lon }, zoom) => {
  const size = TILE * 2 ** zoom;
  const angle = (lat * Math.PI) / 180;
  return { x: ((lon + 180) / 360) * size, y: ((1 - Math.log(Math.tan(angle) + 1 / Math.cos(angle)) / Math.PI) / 2) * size };
};

// The closest zoom that shows every point, then the tiles and the pins in
// pixels from the top left corner. Null without a point that has a position.
export function layoutMap(points, width, height) {
  const known = points.filter((point) => Number.isFinite(point.lat) && Number.isFinite(point.lon));
  if (!known.length) return null;
  for (let zoom = MAX_ZOOM; ; zoom -= 1) {
    const spots = known.map((point) => project(point, zoom));
    const [left, right] = [Math.min(...spots.map(({ x }) => x)), Math.max(...spots.map(({ x }) => x))];
    const [top, bottom] = [Math.min(...spots.map(({ y }) => y)), Math.max(...spots.map(({ y }) => y))];
    if (zoom > 0 && (right - left > width - 2 * MARGIN || bottom - top > height - 2 * MARGIN)) continue;
    const originX = (left + right - width) / 2;
    const originY = (top + bottom - height) / 2;
    const tiles = [];
    for (let x = Math.floor(originX / TILE); x * TILE < originX + width; x += 1) {
      for (let y = Math.floor(originY / TILE); y * TILE < originY + height; y += 1) {
        if (x >= 0 && y >= 0 && x < 2 ** zoom && y < 2 ** zoom) tiles.push({ key: `${zoom}/${x}/${y}`, left: x * TILE - originX, top: y * TILE - originY });
      }
    }
    return { zoom, tiles, pins: known.map((point, index) => ({ point, left: spots[index].x - originX, top: spots[index].y - originY })) };
  }
}

const at = (node, { left, top }) => { node.style.left = `${Math.round(left)}px`; node.style.top = `${Math.round(top)}px`; return node; };

// The pins carry the numbers of the list beside the map, so the page still
// says everything when the tiles cannot be loaded.
export function visitMap(points, width, height = 380) {
  const layout = layoutMap(points, width, height);
  if (!layout) return null;
  const missing = el('p', { class: 'detail-note', hidden: true }, MAP_MISSING);
  const holder = el('div', { class: 'visit-map', role: 'group', 'aria-label': 'Map of your visits' },
    layout.tiles.map((tile) => at(mapTile(tile.key, { onMissing: () => { missing.hidden = false; } }), tile)),
    layout.pins.map((pin) => at(el('a', { class: 'visit-pin', href: `/place.html?id=${encodeURIComponent(pin.point.id)}`, title: pin.point.name, 'aria-label': pin.point.name }, String(points.indexOf(pin.point) + 1)), pin)),
    el('a', { class: 'visit-map-credit', href: 'https://www.openstreetmap.org/copyright', rel: 'noreferrer' }, '© OpenStreetMap contributors'));
  holder.style.width = `${width}px`;
  holder.style.height = `${height}px`;
  return el('div', {}, holder, missing);
}
