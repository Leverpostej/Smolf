// Asset manifest loader (SPEC 1.15). Preloads every image the manifest names and returns a
// bundle of loaded images, with null wherever a file is missing or fails. A missing file only
// logs a warning: the renderers fall back to flat colors and shapes, and physics never looks here.
//
// Bundle shape:
//   { manifest, terrain: { grass: img|null, ... }, wall: img|null, start: img|null,
//     zones: { boost: { dirs: [8 x img|null] }, arrow: {...}, superArrow, arrowDisabled, superArrowDisabled },
//     balls: [img|null, img|null], hole: img|null, flag: img|null,
//     obstacles: { type: { img, white } } }   (white: a white silhouette canvas for hit flashes)

const ZONE_KEYS = ['boost', 'arrow', 'superArrow', 'arrowDisabled', 'superArrowDisabled'];

function loadImage(url) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

/** A white silhouette of an image, for the obstacle hit flash. */
export function whiteSilhouette(img) {
  const c = document.createElement('canvas');
  c.width = img.width;
  c.height = img.height;
  const g = c.getContext('2d');
  g.drawImage(img, 0, 0);
  g.globalCompositeOperation = 'source-in';
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, c.width, c.height);
  return c;
}

/**
 * Loads all images. root: URL prefix where the manifest's basePath is resolved (e.g. '' for the
 * game, '../' for the editor). onProgress(done, total). skipFiles: load nothing (fallback test).
 */
export async function loadAssets(manifest, { root = '', onProgress = () => {}, skipFiles = false } = {}) {
  const base = root + (manifest.basePath || '');
  const jobs = []; // [file, assign(img)]
  const want = (file, assign) => { if (file && !skipFiles) jobs.push([file, assign]); };
  const bundle = {
    manifest, terrain: {}, wall: null, start: null, zones: {}, balls: [null, null], hole: null, flag: null, obstacles: {},
  };

  for (const [name, t] of Object.entries(manifest.terrain || {})) {
    bundle.terrain[name] = null;
    want(t.file, (img) => { bundle.terrain[name] = img; });
  }
  want(manifest.walls && manifest.walls.pattern, (img) => { bundle.wall = img; });
  want(manifest.startZone && manifest.startZone.pattern, (img) => { bundle.start = img; });
  for (const key of ZONE_KEYS) {
    const z = (manifest.zones || {})[key];
    const entry = { dirs: new Array(8).fill(null), rotate: new Array(8).fill(0) };
    bundle.zones[key] = entry;
    if (!z) continue;
    if (Array.isArray(z.dirFiles) && z.dirFiles.length === 8) {
      z.dirFiles.forEach((f, d) => want(f, (img) => { entry.dirs[d] = img; }));
    } else {
      // one east-pointing image, rotated in 45 degree steps by the renderer
      want(z.file, (img) => { for (let d = 0; d < 8; d++) { entry.dirs[d] = img; entry.rotate[d] = d; } });
    }
  }
  (manifest.balls || []).forEach((b, i) => want(b.file, (img) => { bundle.balls[i] = img; }));
  if (manifest.hole) {
    want(manifest.hole.file, (img) => { bundle.hole = img; });
    want(manifest.hole.flagFile, (img) => { bundle.flag = img; });
  }
  for (const [type, o] of Object.entries(manifest.obstacles || {})) {
    bundle.obstacles[type] = { img: null, white: null };
    want(o.file, (img) => { bundle.obstacles[type] = { img, white: whiteSilhouette(img) }; });
  }

  // each distinct file is fetched once, even if several entries name it
  const byFile = new Map();
  for (const [file, assign] of jobs) {
    if (!byFile.has(file)) byFile.set(file, []);
    byFile.get(file).push(assign);
  }
  let done = 0;
  const total = byFile.size;
  onProgress(0, total);
  await Promise.all([...byFile.entries()].map(async ([file, assigns]) => {
    const img = await loadImage(base + file);
    if (img) for (const assign of assigns) assign(img);
    else console.warn(`asset missing, using fallback: ${base}${file}`);
    onProgress(++done, total);
  }));
  return bundle;
}
