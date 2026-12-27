// Everything is kept in this browser only. Works (without remembering) when storage is blocked.
import { DEFAULT_SHORTHAND } from './assist.js';
import { normalise } from './parse.js';

const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };

export const settings = {
  skin: 'auto', sound: 'off', motion: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'calm' : 'full',
  pace: 'lec', clocked: false, ignoreCase: false, recall: 'off', guide: true,
  shorthandOn: true, shorthand: DEFAULT_SHORTHAND, completeOn: true,
  test: { mode: 'time', time: 30, words: 25, punct: false, nums: false },
  ...read('mn2_settings', {}),
};
export const saveSettings = () => write('mn2_settings', settings);

const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

let lib = read('mn2_library', null);
if (!Array.isArray(lib)) {
  // lectures saved by the first version
  lib = (read('mn_lib', []) || []).map(d => ({ id: newId(), at: Date.now(), ...normalise(d), results: {} })).filter(l => l.slides.length);
  if (lib.length) write('mn2_library', lib);
}
export const library = {
  all: () => lib,
  add(data) { const l = { id: newId(), at: Date.now(), results: {}, ...data }; lib.unshift(l); lib = lib.slice(0, 40); this.save(); return l; },
  save() { while (!write('mn2_library', lib) && lib.length > 1) lib.pop(); },
  touch(l) { l.at = Date.now(); lib = [l, ...lib.filter(x => x !== l)]; this.save(); },
  remove(l) { lib = lib.filter(x => x !== l); this.save(); },
  restore(l, i) { lib.splice(i, 0, l); this.save(); },
};

/** results[i] = {wpm, acc, best}; one entry per slide typed */
export function lectureProgress(l) {
  const r = Object.entries(l.results || {}).filter(([i]) => +i < l.slides.length).map(x => x[1]);
  return { done: r.length, wpm: r.length ? Math.round(r.reduce((a, x) => a + x.wpm, 0) / r.length) : 0, acc: r.length ? Math.round(r.reduce((a, x) => a + x.acc, 0) / r.length) : 0 };
}

let hist = read('mn2_history', []), keys = read('mn2_keys', {});
if (!Array.isArray(hist)) hist = [];
export const history = {
  all: () => hist,
  /** Records a finished run. Returns true when it beats every earlier run of the same kind. */
  add(kind, label, stats, runKeys) {
    const best = Math.max(0, ...hist.filter(h => h.kind === kind).map(h => h.wpm)), any = hist.some(h => h.kind === kind);
    hist.push({ at: Date.now(), kind, label, wpm: stats.wpm, acc: stats.acc, secs: Math.round(stats.secs) });
    hist = hist.slice(-600); write('mn2_history', hist);
    for (const [k, [a, b]] of Object.entries(runKeys)) { const e = keys[k] ??= [0, 0]; e[0] += a; e[1] += b; if (e[0] + e[1] > 400) { e[0] /= 2; e[1] /= 2; } }
    write('mn2_keys', keys);
    return any && stats.wpm > best;
  },
  average() { const h = hist.slice(-10); return h.length ? Math.round(h.reduce((a, x) => a + x.wpm, 0) / h.length) : 0; },
  keys: () => keys,
  weakest(n = 8) {
    return Object.entries(keys).filter(([k, [a, b]]) => k !== ' ' && a + b >= 8 && b / (a + b) > .02).map(([k, [a, b]]) => ({ key: k, miss: b / (a + b), seen: Math.round(a + b) })).sort((x, y) => y.miss - x.miss).slice(0, n);
  },
  clear() { hist = []; keys = {}; write('mn2_history', hist); write('mn2_keys', keys); },
};

export const draft = { get: k => read('mn2_draft_' + k, null), set: (k, v) => write('mn2_draft_' + k, v) };
