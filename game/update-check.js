// After a new version is pushed, GitHub Pages lets browsers keep old files for up to about ten
// minutes, so for a while a visitor can get a mix of old and new modules. This asks the server,
// past the cache, which version is current; if it is not the one running, the player is told.

/** Resolves to the newer version string, or null when this one is current (or the check fails). */
export async function newerVersion(running, url = 'game/version.js') {
  try {
    const res = await fetch(url, { cache: 'no-cache' });
    if (!res.ok) return null;
    const m = /VERSION\s*=\s*'([^']+)'/.exec(await res.text());
    return m && m[1] !== running ? m[1] : null;
  } catch {
    return null;
  }
}
