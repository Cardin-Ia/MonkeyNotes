// Help while typing free notes: word completion, shorthand, and a time for every line.

const COMMON = new Set('about after again against because before being below between could does doing down during each from further have having here into itself just more most other over same should some such than that their them then there these they this those through under until very were what when where which while will with would your'.split(' '));

/** Learns words from slides, captions and the notes themselves; suggests the rest of the one being typed. */
export class Vocabulary {
  constructor() { this.words = new Map(); }
  learn(text, weight = 1) {
    for (const w of String(text).match(/\p{L}[\p{L}\p{N}'-]{4,}/gu) || []) {
      const k = w.toLowerCase().replace(/['-]+$/, '');
      if (k.length < 5 || COMMON.has(k)) continue;
      const e = this.words.get(k) || { n: 0, form: w };
      e.n += weight;
      // keep a capital only for words that are always written with one
      if (w[0] === w[0].toLowerCase()) e.form = w.toLowerCase();
      this.words.set(k, e);
    }
  }
  /** Returns the missing tail of the best match, or ''. */
  complete(prefix) {
    if (prefix.length < 3) return '';
    const p = prefix.toLowerCase(); let best = '', score = 0;
    for (const [k, e] of this.words) {
      if (k.length < p.length + 2 || !k.startsWith(p)) continue;
      const s = e.n * 4 - (k.length - p.length) * .1;
      if (!best || s > score) { best = k; score = s; }
    }
    return best.slice(p.length);
  }
}

export const DEFAULT_SHORTHAND = 'bc = because\nw/ = with\nw/o = without\nb/w = between\nimpt = important\ngovt = government\nenv = environment\ndiff = different\neg = for example\nie = that is\nass. = associated\nprob = probably';

export function readShorthand(src) {
  const map = new Map();
  for (const line of String(src).split('\n')) {
    const i = line.indexOf('=');
    if (i < 1) continue;
    const k = line.slice(0, i).trim().toLowerCase(), v = line.slice(i + 1).trim();
    if (k && v && !/\s/.test(k)) map.set(k, v);
  }
  return map;
}

/** Called just after a space or punctuation lands at `caret`. Returns {from, to, text} to replace, or null. */
export function expand(value, caret, map) {
  const m = /(^|\s)(\S+)([\s,;:])$/.exec(value.slice(0, caret));
  if (!m) return null;
  let out = map.get(m[2].toLowerCase());
  if (!out) return null;
  if (m[2][0] !== m[2][0].toLowerCase()) out = out[0].toUpperCase() + out.slice(1);
  const to = caret - m[3].length;
  return { from: to - m[2].length, to, text: out, was: m[2] };
}

/** Keep each line's time when the text around it changes; new or first-filled lines get `now`. */
export function restamp(oldLines, oldTimes, lines, now) {
  let a = 0, b = 0;
  const min = Math.min(oldLines.length, lines.length);
  while (a < min && oldLines[a] === lines[a]) a++;
  while (b < min - a && oldLines[oldLines.length - 1 - b] === lines[lines.length - 1 - b]) b++;
  const midOld = oldLines.length - a - b;
  return lines.map((l, i) => {
    let t = null;
    if (i < a) t = oldTimes[i];
    else if (i >= lines.length - b) t = oldTimes[oldLines.length - (lines.length - i)];
    else if (i - a < midOld) t = oldTimes[i];
    return l.trim() ? t ?? now : null;
  });
}
