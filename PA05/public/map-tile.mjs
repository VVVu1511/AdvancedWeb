// A map picture from OpenStreetMap. Some networks cannot reach it: then our own
// server is asked for the same picture (src/features/tiles.mjs), and if that
// fails too, onMissing runs and no broken picture is left on the page.
export function mapTile(key, { alt = '', onMissing = () => {} } = {}) {
  const image = document.createElement('img');
  image.alt = alt;
  image.draggable = false;
  const sources = [`https://tile.openstreetmap.org/${key}.png`, `/tiles/${key}.png`];
  const next = () => {
    const source = sources.shift();
    if (source) image.src = source;
    else { image.remove(); onMissing(); }
  };
  image.addEventListener('error', next);
  next();
  return image;
}

export const MAP_MISSING = 'The map background could not be loaded. The pins are still in the right position.';
