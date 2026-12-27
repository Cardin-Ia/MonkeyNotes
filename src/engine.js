// The typing engine. Word based: a slip costs you that word, never the rest of the slide.
import { sameChar } from './text.js';

const MAX_EXTRA = 8;

export class Run {
  /** @param {string} text @param {{ignoreCase?:boolean}} opts */
  constructor(text, opts = {}) {
    this.ignoreCase = !!opts.ignoreCase;
    this.words = []; this.total = 0;
    this.add(text);
    this.at = 0;
    this.started = 0; this.ended = 0; this.pausedAt = 0; this.pausedFor = 0;
    this.hits = 0; this.misses = 0; this.streak = 0; this.bestStreak = 0;
    this.log = [];   // [seconds, ok]
    this.keys = {};  // expected character -> [hits, misses]
  }

  add(text) {
    for (const t of text.split(/\s+/).filter(Boolean)) {
      const chars = [...t];
      this.words.push({ chars, typed: [], start: this.total, done: false });
      this.total += chars.length + 1;
    }
  }

  get word() { return this.words[this.at]; }
  get over() { return !!this.ended; }
  get expected() { const w = this.word; return this.over ? '' : w.chars[w.typed.length] ?? ' '; }
  same(a, b) { return sameChar(a, b, this.ignoreCase); }
  isRight(w) { return w.typed.length === w.chars.length && w.chars.every((c, i) => this.same(w.typed[i], c)); }

  begin(now) { if (!this.started) this.started = now; }
  pause(now) { if (this.started && !this.pausedAt && !this.over) this.pausedAt = now; }
  resume(now) { if (this.pausedAt) { this.pausedFor += now - this.pausedAt; this.pausedAt = 0; } }
  elapsed(now) { return this.started ? Math.max(0, (this.ended || this.pausedAt || now) - this.started - this.pausedFor) / 1000 : 0; }

  stroke(want, ok, now) {
    if (ok) { this.hits++; this.streak++; this.bestStreak = Math.max(this.bestStreak, this.streak); }
    else { this.misses++; this.streak = 0; }
    if (want) { const k = this.keys[want.toLowerCase()] ??= [0, 0]; k[ok ? 0 : 1]++; }
    this.log.push([this.elapsed(now), ok]);
    return ok;
  }

  /** Type one character. Returns 'ok', 'bad', 'word' (moved on), 'end' or null (ignored). */
  type(ch, now) {
    if (this.over) return null;
    const w = this.word;
    if (/\s/.test(ch)) {
      if (!w.typed.length) return null;
      this.begin(now); this.resume(now);
      this.stroke(' ', this.isRight(w), now);
      w.done = true;
      if (this.at === this.words.length - 1) { this.finish(now); return 'end'; }
      this.at++;
      return 'word';
    }
    if (w.typed.length >= w.chars.length + MAX_EXTRA) return null;
    this.begin(now); this.resume(now);
    const want = w.chars[w.typed.length], ok = want != null && this.same(ch, want);
    w.typed.push(ch);
    this.stroke(want, ok, now);
    if (this.at === this.words.length - 1 && this.isRight(w)) { w.done = true; this.finish(now); return 'end'; }
    return ok ? 'ok' : 'bad';
  }

  /** Delete one character, or the whole word; at the start of a word step back into the one before. */
  back(wholeWord = false) {
    if (this.over) return false;
    if (!this.word.typed.length) {
      if (!this.at) return false;
      this.at--; this.word.done = false;
      if (wholeWord) this.word.typed = [];
      return true;
    }
    if (wholeWord) this.word.typed = []; else this.word.typed.pop();
    return true;
  }

  finish(now) { if (!this.over) { this.resume(now); this.ended = now; if (!this.started) this.started = now; } }

  /** Characters of the target reached so far, for pacing and progress. */
  get reached() { const w = this.word; return this.over && w.done ? this.total - 1 : w.start + Math.min(w.typed.length, w.chars.length); }

  /** Characters that count towards speed: whole correct words plus the correct start of the current one. */
  get correct() {
    let n = 0;
    this.words.slice(0, this.at + 1).forEach((w, i) => {
      if (w.done) { if (this.isRight(w)) n += w.chars.length + (i < this.words.length - 1 ? 1 : 0); }
      else for (let j = 0; j < w.typed.length && this.same(w.typed[j], w.chars[j]); j++) n++;
    });
    return n;
  }

  stats(now) {
    const secs = this.elapsed(now), min = secs / 60, strokes = this.hits + this.misses;
    return {
      secs, wpm: secs > .8 ? Math.round(this.correct / 5 / min) : 0,
      raw: secs > .8 ? Math.round(strokes / 5 / min) : 0,
      acc: strokes ? Math.round(this.hits / strokes * 100) : 100,
      streak: this.bestStreak, consistency: this.consistency(),
    };
  }

  /** Speed over the run: [{t, wpm, errors}] in even slices, smoothed a little. */
  series(slices = 40) {
    const end = this.elapsed(this.ended || 0) || (this.log.at(-1)?.[0] ?? 0);
    if (end < 2) return [];
    const n = Math.max(3, Math.min(slices, Math.floor(end))), step = end / n;
    const good = Array(n).fill(0), errors = Array(n).fill(0);
    for (const [t, ok] of this.log) { const i = Math.min(n - 1, Math.floor(t / step)); if (ok) good[i]++; else errors[i]++; }
    return good.map((_, i) => {
      const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1);
      const sum = good.slice(a, b + 1).reduce((x, y) => x + y, 0);
      return { t: (i + 1) * step, wpm: Math.round(sum / 5 / ((b - a + 1) * step / 60)), errors: errors[i] };
    });
  }

  consistency() {
    const v = this.series().map(p => p.wpm);
    if (v.length < 3) return 100;
    const m = v.reduce((a, b) => a + b, 0) / v.length;
    if (!m) return 0;
    const sd = Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / v.length);
    return Math.max(0, Math.round(100 * (1 - sd / m)));
  }

  missedWords() { return [...new Set(this.words.filter(w => w.done && !this.isRight(w)).map(w => w.chars.join('')))]; }
}

/** The lecturer's speed for one slide, in wpm. */
export function lecturerPace(slide, { clocked = false } = {}) {
  if (!slide.win) return 130;
  const exact = slide.text.length / 5 / (slide.win / 60);
  return clocked ? Math.max(5, exact) : Math.round(Math.min(160, Math.max(110, exact)));
}
