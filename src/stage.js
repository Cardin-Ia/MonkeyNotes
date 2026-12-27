// Stands in for the 3D scene, which arrives after the page is ready to type in (or never, if switched off).
// Calls made early are safe: lasting ones are remembered and replayed, passing ones are dropped.
let real = null, asked = false;
const kept = new Map();
export const stage = {};
for (const m of ['setSkin', 'setCalm', 'setMood', 'setHeat', 'setNext']) stage[m] = v => { kept.set(m, v); real?.[m](v); };
for (const m of ['press', 'release', 'cheer']) stage[m] = (...a) => real?.[m](...a);

const fetchScript = src => new Promise((ok, no) => {
  const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => { s.remove(); no(Error('3D unavailable')); }; document.head.append(s);
});
const quiet = () => new Promise(ok => {
  const idle = () => window.requestIdleCallback ? requestIdleCallback(ok, { timeout: 1500 }) : setTimeout(ok, 200);
  if (document.readyState === 'complete') idle(); else addEventListener('load', idle, { once: true });
});

/** Fetches and starts the scene once. Resolves false when it cannot run here; the page works without it. */
export async function loadStage(canvas) {
  if (asked) return !!real; asked = true;
  await quiet();
  const file = document.documentElement.dataset.scene; // name plus a version, so a cached old scene never meets a new page
  try {
    await fetchScript(file).catch(() => fetchScript(file.split('?')[0]));
    canvas.hidden = false;
    real = window.monkeyStage.createStage(canvas, { reduced: kept.get('setCalm') });
    for (const [m, v] of kept) real[m](v);
    canvas.classList.add('in'); return true;
  } catch { canvas.hidden = true; return false; }
}
