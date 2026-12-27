// The typing surface: draws the text, reads the keyboard, moves the carets.
import { el } from './dom.js';
import { Run } from './engine.js';

const HOLD = new Set('about after again against because before being below between could does during each from further have having here into just more most other over same should some such than that their them then there these they this those through under until very were what when where which while will with would your'.split(' '));
const SENTINEL = ' '; // keeps something in the field so a backspace at the start of a word is still seen
const DEAD = /^[´`^¨~˜ˆ]$/;

export class Typist {
  /** on: {key(ch, ok), tick(info), end(run, stats), reset()} */
  constructor(root, on) {
    this.on = on; this.root = root;
    this.input = el('input', { class: 'catch', type: 'text', autocomplete: 'off', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false', 'aria-label': 'Type the text shown' });
    this.inner = el('div', { class: 'inner', 'aria-hidden': 'true' });
    this.said = el('p', { class: 'sr', id: root.id + '-text' }); this.input.setAttribute('aria-describedby', this.said.id);
    this.caret = el('i', { class: 'caret' }); this.ghost = el('i', { class: 'caret ghost', title: 'Pace' });
    this.wake = el('button', { class: 'wake', type: 'button', hidden: true, onclick: () => this.focus() }, 'Click or press any key to keep typing');
    root.append(this.said, this.inner, this.input, this.wake);
    this.input.addEventListener('input', e => this.read(e));
    this.input.addEventListener('paste', e => e.preventDefault());
    this.input.addEventListener('drop', e => e.preventDefault());
    this.input.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); if (this.run?.at === this.run?.words.length - 1) { this.strike(' '); this.settle(); } } });
    this.input.addEventListener('blur', () => { if (this.run && !this.run.over) { if (!this.clock) this.run.pause(performance.now()); this.wake.hidden = false; root.classList.add('away'); } });
    this.input.addEventListener('focus', () => { this.wake.hidden = true; root.classList.remove('away'); });
    root.addEventListener('mousedown', e => { if (e.target !== this.input) { e.preventDefault(); this.focus(); } });
    const ro = new ResizeObserver(() => { this.spots = null; this.place(true); }); ro.observe(root);
    document.fonts?.ready.then(() => { this.spots = null; this.place(true); });
    this.frame = this.frame.bind(this);
  }

  focus() { this.input.focus({ preventScroll: true }); }

  /** opts: limit (seconds), refill() for endless text, pace (wpm or 0), clock (pace runs from load), recall, ignoreCase */
  load(text, opts = {}) {
    Object.assign(this, { limit: 0, refill: null, pace: 0, clock: false, recall: 'off' }, opts);
    this.run = new Run(text, { ignoreCase: opts.ignoreCase });
    this.said.textContent = this.recall === 'off' ? text : 'Recall mode: some letters are hidden.';
    this.inner.replaceChildren(this.caret, this.ghost); this.nodes = []; this.spots = null;
    this.loadedAt = performance.now(); this.lineY = 0; this.inner.style.transform = '';
    this.grow(); this.settle(); this.place(true); this.wake.hidden = true; this.root.classList.remove('away');
    if (!this.raf) this.raf = requestAnimationFrame(this.frame);
  }
  stop() { cancelAnimationFrame(this.raf); this.raf = 0; }

  hides(word, i) {
    if (this.recall === 'off' || !/\p{L}/u.test(word.chars[i])) return false;
    const w = word.chars.join('').toLowerCase().replace(/[^\p{L}\p{N}]/gu, ''), first = word.chars.findIndex(c => /[\p{L}\p{N}]/u.test(c));
    if (this.recall === 'key') return i > first && w.length >= 5 && !HOLD.has(w);
    return i > first;
  }

  grow() {
    while (this.nodes.length < this.run.words.length) {
      const w = this.run.words[this.nodes.length], n = el('span', { class: 'w' });
      w.chars.forEach((c, i) => { const h = this.hides(w, i); n.append(el('span', { class: h ? 'c hid' : 'c' }, h ? '_' : c)); });
      this.nodes.push(n); this.inner.append(n, ' ');
    }
  }

  paint(i) {
    const w = this.run.words[i], n = this.nodes[i]; if (!w) return;
    while (n.children.length > Math.max(w.chars.length, w.typed.length)) n.lastChild.remove();
    for (let k = 0; k < Math.max(w.chars.length, w.typed.length); k++) {
      const extra = k >= w.chars.length, got = w.typed[k], ok = got != null && !extra && this.run.same(got, w.chars[k]);
      const c = n.children[k] || n.appendChild(el('span'));
      const hidden = !extra && got == null && !w.done && this.hides(w, k);
      const text = extra ? got : hidden ? '_' : w.chars[k], cls = 'c' + (hidden ? ' hid' : '') + (extra ? ' bad extra' : got != null ? ok ? ' ok' : ' bad' : w.done ? ' missed' : '');
      if (c.textContent !== text) c.textContent = text;
      if (c.className !== cls) c.className = cls;
    }
    n.className = 'w' + (w.done ? this.run.isRight(w) ? ' right' : ' wrong' : '');
  }

  strike(ch) {
    const before = this.run.at, want = this.run.expected, res = this.run.type(ch, performance.now());
    if (!res) return;
    const w = this.run.words[before], ok = res === 'word' || res === 'end' ? this.run.isRight(w) : res === 'ok';
    this.paint(before); this.spots = null;
    this.on.key(res === 'word' ? ' ' : ok ? want : ch, ok);
    if (this.refill && this.run.words.length - this.run.at < 40) { this.run.add(this.refill()); this.grow(); }
    if (res === 'end') this.end();
  }

  read(e) {
    const run = this.run; if (!run || run.over) return;
    const v = this.input.value;
    if (e.isComposing && DEAD.test(v.slice(-1))) return;
    if (!v.startsWith(SENTINEL)) {
      const whole = /Word|Line/.test(e.inputType || ''), from = run.at;
      if (run.back(whole)) { this.paint(from); this.paint(run.at); }
    } else {
      const body = [...v.slice(1)], cur = run.word.typed; let same = 0;
      while (same < cur.length && same < body.length && cur[same] === body[same]) same++;
      const from = run.at;
      for (let i = cur.length; i > same; i--) run.back();
      if (cur.length !== same || body.length === same) this.paint(from);
      for (const ch of body.slice(same)) { this.strike(ch); if (run.over) break; }
    }
    this.spots = null; this.settle(); this.place(); this.tick();
  }

  settle() { if (this.run.over) { this.input.value = ''; return; } this.input.value = SENTINEL + this.run.word.typed.join(''); this.input.setSelectionRange(99, 99); }

  end() {
    const run = this.run; if (this.told === run) return; this.told = run;
    this.stop(); this.place(); this.tick(); this.on.end(run, run.stats(performance.now()));
  }

  spot(i) { // where the caret stands before target character i
    this.spots ??= new Map();
    if (this.spots.has(i)) return this.spots.get(i);
    const ws = this.run.words; let a = 0, b = ws.length - 1;
    while (a < b) { const m = (a + b + 1) >> 1; if (ws[m].start <= i) a = m; else b = m - 1; }
    const k = i - ws[a].start, n = this.nodes[a].children, c = n[Math.min(k, n.length - 1)];
    const p = { x: c.offsetLeft + (k >= n.length ? c.offsetWidth : 0), y: c.offsetTop, h: c.offsetHeight };
    this.spots.set(i, p); return p;
  }

  place(jump) {
    if (!this.run || !this.root.clientHeight) return;
    const w = this.run.word, n = this.nodes[this.run.at].children, k = w.typed.length, c = n[Math.min(k, n.length - 1)];
    const x = c.offsetLeft + (k >= n.length ? c.offsetWidth : 0), y = c.offsetTop, h = c.offsetHeight;
    this.caret.style.transform = `translate(${x}px,${y}px)`; this.caret.style.height = h + 'px';
    const line = parseFloat(getComputedStyle(this.inner).lineHeight), top = Math.max(0, Math.round(y / line) * line - line);
    const target = Math.min(top, Math.max(0, this.inner.scrollHeight - this.root.clientHeight));
    if (jump) { this.inner.style.transition = 'none'; requestAnimationFrame(() => { this.inner.style.transition = ''; }); }
    this.inner.style.transform = `translateY(${-target}px)`;
  }

  /** Characters the pace caret has covered. */
  get paced() { const now = performance.now(), t = this.clock ? (now - this.loadedAt) / 1000 : this.run.elapsed(now); return Math.min(this.run.total - 1, t * this.pace * 5 / 60); }

  tick() {
    const now = performance.now(), run = this.run;
    this.on.tick({ stats: run.stats(now), streak: run.streak, progress: run.reached / (run.total - 1), paced: this.paced / (run.total - 1), ahead: Math.round((run.reached - this.paced) / 5), started: !!run.started, next: run.expected, left: this.limit ? Math.max(0, this.limit - run.elapsed(now)) : 0, clock: (now - this.loadedAt) / 1000 });
  }

  frame(now) {
    this.raf = requestAnimationFrame(this.frame);
    const run = this.run;
    if (this.limit && run.started && !run.over && run.elapsed(now) >= this.limit) { run.finish(run.started + run.pausedFor + this.limit * 1000); return this.end(); }
    const on = this.pace && (this.clock || run.started) && !run.over;
    this.ghost.hidden = !on;
    if (on) {
      const p = this.paced, i = Math.floor(p), a = this.spot(i), b = i + 1 < run.total - 1 ? this.spot(i + 1) : a;
      this.ghost.style.transform = `translate(${b.y === a.y ? a.x + (b.x - a.x) * (p - i) : a.x}px,${a.y}px)`; this.ghost.style.height = a.h + 'px';
    }
    if (!this.lastTick || now - this.lastTick > 120) { this.lastTick = now; this.tick(); }
  }
}
