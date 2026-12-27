// Turns whatever a student pastes (captions, transcripts, slide text, notes) into typing-sized slides.
import { clean, countWords, formatClock, parseClock } from './text.js';

const MAX_WORDS = 70;   // one slide should take a minute or two to type
const CUE_WINDOW = 45;  // seconds of captions gathered into one slide

const CUE = /^\s*(?:(\d+):)?(\d{1,2}):(\d{2})[.,]\d{1,3}\s*-->/;
const STAMP = /^\s*[[(]?((?:\d+:)?\d{1,3}:\d{2})[\])]?(?:\s*[-:]\s+|\s+|$)/;
const SLIDE = /^\s*\[Slide (\d+)\]\s*/i;
const HEAD = /^\s*#{1,6}\s+(.+?)\s*#*$/;
const FILE = /^===\s*(.+?)\s*===$/;

const ABBREV = /\b(?:e\.g|i\.e|etc|vs|cf|Dr|Mr|Mrs|Ms|Prof|Fig|Eq|No)\.$/;
const sentences = s => s.split(/(?<=[.!?]["')\]]?)\s+/).reduce((out, part) => {
  if (out.length && ABBREV.test(out[out.length - 1])) out[out.length - 1] += ' ' + part;
  else if (part) out.push(part);
  return out;
}, []);

export function makeTitle(text, max = 6) {
  const first = clean(text).replace(/^[-*]\s*/, '');
  const words = first.split(' ');
  const clause = first.split(/[.,;:!?](?:\s|$)/)[0].split(' ');
  if (clause.length <= max) return clause.join(' ');
  return words.slice(0, max).join(' ').replace(/[^\p{L}\p{N})]+$/u, '') + '...';
}

/** Split a long body into pieces of at most MAX_WORDS, on sentence ends where possible. */
function chunk(lines) {
  const units = lines.flatMap(l => {
    const out = [];
    for (const s of sentences(l)) {
      const w = s.split(/\s+/);
      if (w.length <= MAX_WORDS) out.push(s);
      else for (let i = 0; i < w.length; i += 40) out.push(w.slice(i, i + 40).join(' '));
    }
    return out;
  });
  const out = []; let cur = [], n = 0;
  for (const u of units) {
    const k = countWords(u);
    if (cur.length && n + k > MAX_WORDS) { out.push(cur); cur = []; n = 0; }
    cur.push(u); n += k;
  }
  if (cur.length) {
    // don't leave a two-word orphan slide behind
    if (out.length && n < 8) out[out.length - 1].push(...cur); else out.push(cur);
  }
  return out;
}

function cuesToBlocks(cues) {
  const blocks = []; let cur = null, last = '';
  for (const c of cues) {
    let text = c.text.replace(/<[^>]+>/g, '').replace(/\{\\[^}]*\}/g, '').replace(/\s+/g, ' ').trim();
    if (!text || text === last) continue;
    // rolling captions repeat the previous line at the start of the next cue
    if (last && text.startsWith(last)) { const rest = text.slice(last.length).trim(); last = text; text = rest; } else last = text;
    if (!text) continue;
    if (!cur || (c.at - cur.at >= CUE_WINDOW && /[.!?]$/.test(cur.text)) || c.at - cur.at >= CUE_WINDOW * 1.6 || c.at < cur.at) {
      cur = { at: c.at, text }; blocks.push(cur);
    } else cur.text += ' ' + text;
  }
  return blocks.map(b => ({ time: formatClock(b.at), lines: [b.text] }));
}

function readCaptions(raw) {
  const cues = []; let cur = null;
  for (const line of raw.split('\n')) {
    const m = CUE.exec(line);
    if (m) { cur = { at: (+m[1] || 0) * 3600 + +m[2] * 60 + +m[3], text: '' }; cues.push(cur); }
    else if (!line.trim()) cur = null;
    else if (cur) cur.text += ' ' + line;
  }
  return cuesToBlocks(cues);
}

function readProse(raw) {
  const blocks = []; let cur = null, file = '', blank = true, stamps = 0;
  const open = o => { cur = { lines: [], file, ...o }; blocks.push(cur); return cur; };
  for (const line of raw.split('\n')) {
    let s = line.trim(), m;
    if (!s) { blank = true; continue; }
    if ((m = FILE.exec(s))) { file = m[1]; cur = null; blank = true; continue; }
    if ((m = HEAD.exec(s))) {
      let t = m[1], at = '';
      const st = STAMP.exec(t); if (st) { at = st[1]; t = t.slice(st[0].length); }
      open({ title: t || '', time: at, held: true }); blank = false; continue;
    }
    if ((m = SLIDE.exec(s))) { open({ slide: +m[1], held: true }); s = s.slice(m[0].length); if (!s) { blank = false; continue; } }
    else if ((m = STAMP.exec(s)) && parseClock(m[1]) != null) {
      const rest = s.slice(m[0].length); stamps++;
      if (cur?.held && !cur.time && !cur.lines.length) cur.time = m[1]; else open({ time: m[1], stamp: true });
      if (!rest) { blank = false; continue; }
      s = rest;
    } else if (!cur || (blank && !cur.held && cur.lines.length)) open({});
    cur.lines.push(s.replace(/^(?:[-*+•]|\d+[.)])\s+/, '').replace(/\*\*(.+?)\*\*/g, '$1').replace(/^[?!]\s+/, ''));
    blank = false;
  }
  // A pasted caption track has a stamp every few seconds: gather those the way captions are gathered.
  const timed = blocks.filter(b => b.stamp);
  if (stamps > 8 && timed.length === blocks.length) {
    const at = timed.map(b => parseClock(b.time)), gaps = at.slice(1).map((t, i) => t - at[i]).sort((a, b) => a - b);
    if (gaps[gaps.length >> 1] < 20) return cuesToBlocks(timed.map((b, i) => ({ at: at[i], text: b.lines.join(' ') })));
  }
  return blocks;
}

/** @returns {{title:string, slides:{slide:number,time:string,title:string,notes:string[]}[]}} */
export function parseLecture(raw) {
  raw = String(raw || '').replace(/\r\n?/g, '\n').replace(/^\uFEFF/, '');
  let title = '';
  const isCaptions = CUE.test(raw.split('\n').find(l => l.includes('-->')) || '');
  const blocks = isCaptions ? readCaptions(raw) : readProse(raw);
  const file = blocks.find(b => b.file)?.file;
  if (file) title = clean(file.replace(/\.[a-z0-9]{2,4}$/i, '').replace(/[_-]+/g, ' '));
  // A lone heading above everything names the lecture, not a slide.
  if (blocks.length > 1 && blocks[0].title && !blocks[0].lines.length) title = clean(blocks.shift().title);

  const slides = [];
  for (const b of blocks) {
    const lines = b.lines.map(l => clean(l)).filter(l => /[\p{L}\p{N}]/u.test(l));
    if (!lines.length) continue;
    // a slide's short first line is its heading, not something to type
    if (b.slide && !b.title && lines.length > 1 && countWords(lines[0]) <= 10 && !/[.!?]$/.test(lines[0])) b.title = lines.shift();
    const parts = chunk(lines), base = clean(b.title || '') || makeTitle(lines[0]);
    parts.forEach((notes, i) => slides.push({
      slide: b.slide || 0,
      time: i ? '' : b.time || '',
      title: parts.length > 1 && b.title ? `${base} (${i + 1})` : i ? makeTitle(notes[0]) : base,
      notes,
    }));
  }
  return { title: title || (slides[0] ? makeTitle(slides[0].title) : ''), slides };
}

/** Clean slides from any source (parser, AI, an old save) and work out how long the lecturer spends on each. */
export function normalise(data) {
  const list = Array.isArray(data) ? data : Array.isArray(data?.slides) ? data.slides : [];
  const slides = list.map(s => {
    const src = Array.isArray(s?.notes) ? s.notes : [s?.notes ?? s?.text ?? ''];
    const notes = src.map(clean).filter(Boolean);
    const time = parseClock(String(s?.time || '')) != null ? String(s.time).trim() : '';
    return { slide: parseInt(s?.slide) || 0, time, title: clean(s?.title) || makeTitle(notes[0] || ''), notes, text: notes.join(' ') };
  }).filter(s => s.text);
  slides.forEach((s, i) => {
    const a = parseClock(s.time), b = slides[i + 1] ? parseClock(slides[i + 1].time) : null;
    s.win = a != null && b != null && b > a ? b - a : 0;
  });
  return { title: clean(data?.title) || 'Untitled lecture', slides };
}

export const toMarkdown = lec => `# ${lec.title}\n\n` + lec.slides.map(s =>
  `## ${s.time ? s.time + ' ' : ''}${s.title}\n` + s.notes.map(n => `- ${n}`).join('\n')).join('\n\n') + '\n';

/** Free notes from a live lecture, with a time per line, to text the parser understands. */
export function liveToText(title, lines, times) {
  const out = title ? [`# ${title}`, ''] : [], headed = lines.some(l => HEAD.test(l)); let fresh = true;
  lines.forEach((l, i) => {
    const h = HEAD.exec(l), t = times[i] != null ? formatClock(times[i]) + ' ' : '';
    if (!l.trim()) { fresh = true; out.push(''); return; }
    if (h) out.push('', `## ${t}${h[1]}`);
    else out.push(!headed && fresh ? t + l : l);
    fresh = false;
  });
  return out.join('\n');
}
