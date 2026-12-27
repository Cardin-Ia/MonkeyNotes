import test from 'node:test';
import assert from 'node:assert/strict';
import { clean, parseClock, formatClock, sameChar } from '../src/text.js';
import { parseLecture, normalise, toMarkdown } from '../src/parse.js';
import { Run, lecturerPace } from '../src/engine.js';
import { Vocabulary, expand, readShorthand, restamp } from '../src/assist.js';

const typeAll = (run, s, t = 1000, step = 100) => { for (const c of s) run.type(c, t += step); return t; };

test('clean keeps meaning instead of deleting it', () => {
  assert.equal(clean('café — “résumé”…'), 'café - "résumé"...');
  assert.equal(clean('Δx ≤ 3 → α²'), 'Deltax <= 3 -> alpha^2');
  assert.equal(clean('Привет мир'), 'Привет мир');
  assert.ok(sameChar('e', 'é')); assert.ok(!sameChar('E', 'é')); assert.ok(sameChar('E', 'é', true));
});

test('clock', () => {
  assert.equal(parseClock('1:02:03'), 3723); assert.equal(parseClock('04:30'), 270); assert.equal(parseClock('x'), null);
  assert.equal(formatClock(3723), '1:02:03'); assert.equal(formatClock(65), '1:05');
});

test('SRT captions become timed slides with no cue numbers or arrows', () => {
  let srt = ''; for (let i = 0; i < 40; i++) srt += `${i + 1}\n00:0${Math.floor(i * 5 / 60)}:${String(i * 5 % 60).padStart(2, '0')},000 --> 00:00:00,000\n<i>This is caption number ${i}.</i>\n\n`;
  const d = parseLecture(srt), all = d.slides.flatMap(s => s.notes).join(' ');
  assert.ok(d.slides.length >= 3 && d.slides.length <= 6);
  assert.ok(!/-->|<i>/.test(all)); assert.match(all, /number 39/);
  assert.equal(d.slides[0].time, '0:00');
});

test('rolling captions are not doubled', () => {
  const d = parseLecture('WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nhello there\n\n00:00:02.000 --> 00:00:03.000\nhello there my friend\n');
  assert.equal(d.slides[0].notes.join(' '), 'hello there my friend');
});

test('a pasted caption track with a stamp on every line is gathered', () => {
  let s = ''; for (let i = 0; i < 60; i++) s += `${formatClock(i * 4)}\nword${i} goes here\n`;
  const d = parseLecture(s);
  assert.ok(d.slides.length < 8); assert.match(d.slides.at(-1).notes.join(' '), /word59/);
});

test('stamped paragraphs, slide tags, headings and file names', () => {
  const d = parseLecture('=== week_3-caches.pdf ===\n\n[Slide 2] Caches are fast. They are small.\n\n[Slide 3]\nLocality matters.\n\nStill slide three.');
  assert.equal(d.title, 'week 3 caches');
  assert.deepEqual(d.slides.map(s => s.slide), [2, 3]);
  assert.match(d.slides[1].notes.join(' '), /Still slide three/);
  const e = parseLecture('# Biology\n\n## 02:10 Cells\n- Cells divide.\n- They grow.\n\n## Energy\nATP stores energy.');
  assert.equal(e.title, 'Biology');
  assert.deepEqual(e.slides.map(s => [s.title, s.time]), [['Cells', '02:10'], ['Energy', '']]);
  assert.deepEqual(e.slides[0].notes, ['Cells divide.', 'They grow.']);
});

test('a slide heading becomes the title and is not typed', () => {
  const s = parseLecture('[Slide 1]\nPhotosynthesis\nPlants turn light into sugar.').slides[0];
  assert.equal(s.title, 'Photosynthesis'); assert.deepEqual(s.notes, ['Plants turn light into sugar.']);
});

test('nothing is dropped from long text, and slides stay typing sized', () => {
  const raw = Array.from({ length: 400 }, (_, i) => `Sentence number ${i} has six words.`).join(' ');
  const d = parseLecture(raw), all = d.slides.flatMap(s => s.notes).join(' ');
  assert.equal((all.match(/Sentence/g) || []).length, 400);
  assert.ok(d.slides.every(s => s.notes.join(' ').split(' ').length <= 78));
  const blob = parseLecture('word '.repeat(500));
  assert.equal(blob.slides.flatMap(s => s.notes).join(' ').split(' ').length, 500);
});

test('decimals and abbreviations do not split sentences', () => {
  assert.deepEqual(parseLecture('Pi is 3.14 exactly. Use tools, e.g. a ruler. Done.').slides[0].notes, ['Pi is 3.14 exactly.', 'Use tools, e.g. a ruler.', 'Done.']);
});

test('markdown round trip and junk input', () => {
  const a = normalise(parseLecture('# T\n\n## 0:00 One\n- First point.\n\n## 1:00 Two\n- Second point.'));
  assert.equal(a.slides[0].win, 60);
  assert.deepEqual(normalise(parseLecture(toMarkdown(a))), a);
  assert.deepEqual(normalise(null).slides, []); assert.deepEqual(parseLecture('\n\n').slides, []);
  assert.deepEqual(normalise({ slides: [{ notes: 'a string' }, null] }).slides[0].notes, ['a string']);
});

test('a missed letter only costs its own word', () => {
  const r = new Run('main memory is slow'); typeAll(r, 'mai memory is slow');
  assert.ok(r.over); assert.deepEqual(r.missedWords(), ['main']);
  assert.equal(r.correct, 'memory is slow'.length);
});

test('backspace, stepping back, whole-word delete, extras', () => {
  const r = new Run('ab cd');
  typeAll(r, 'ax '); assert.equal(r.at, 1);
  assert.ok(r.back()); assert.equal(r.at, 0); r.back(); r.type('b', 2000);
  assert.ok(r.isRight(r.word)); r.type(' ', 2100); r.type('c', 2200); r.back(true); assert.equal(r.word.typed.length, 0);
  typeAll(r, 'cxefghijklmnop'); assert.equal(r.word.typed.length, 10); assert.ok(!r.over);
  assert.equal(new Run('a b').type(' ', 1), null);
});

test('speed, accuracy, pausing', () => {
  const text = 'aaaa '.repeat(12).trim(), r = new Run(text);
  typeAll(r, text, 0, 200); const s = r.stats(1e9);
  assert.equal(s.acc, 100); assert.ok(Math.abs(s.wpm - 60) <= 2, String(s.wpm));
  const p = new Run('ab cd'); p.type('a', 1000); p.pause(2000); assert.equal(p.elapsed(9000), 1); p.type('b', 9000); assert.equal(p.elapsed(9500), 1.5);
});

test('lecturer pace', () => {
  assert.equal(lecturerPace({ win: 0, text: '' }), 130);
  assert.equal(lecturerPace({ win: 130, text: 'x'.repeat(150) }), 110);
  assert.equal(Math.round(lecturerPace({ win: 60, text: 'x'.repeat(250) }, { clocked: true })), 50);
});

test('completion and shorthand', () => {
  const v = new Vocabulary(); v.learn('Mitochondria make energy. mitochondria mitosis');
  assert.equal(v.complete('mito'), 'chondria'); assert.equal(v.complete('mi'), ''); assert.equal(v.complete('mitos'), 'is');
  const map = readShorthand('bc = because\nw/ = with');
  assert.deepEqual(expand('it is bc ', 9, map), { from: 6, to: 8, text: 'because', was: 'bc' });
  assert.equal(expand('Bc ', 3, map).text, 'Because'); assert.equal(expand('abc ', 4, map), null);
});

test('line times survive edits around them', () => {
  assert.deepEqual(restamp(['a', 'b'], [1, 2], ['a', 'new', 'b'], 9), [1, 9, 2]);
  assert.deepEqual(restamp(['a', 'b'], [1, 2], ['a', 'bc'], 9), [1, 2]);
  assert.deepEqual(restamp(['a', 'b', 'c'], [1, 2, 3], ['a', 'c'], 9), [1, 3]);
  assert.deepEqual(restamp(['a'], [1], ['a', ''], 9), [1, null]);
});
