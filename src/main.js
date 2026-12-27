import { $, el, copy, saveFile, toast } from './dom.js';
import { settings, saveSettings, library, lectureProgress, history, draft } from './store.js';
import { parseLecture, normalise, toMarkdown } from './parse.js';
import { lecturerPace } from './engine.js';
import { formatClock, countWords, plural } from './text.js';
import { randomWords, weakWords, quote, DEMO } from './words.js';
import { Typist } from './typist.js';
import { lineChart } from './charts.js';
import { keySound, chime } from './sound.js';
import { readFile, ACCEPT } from './files.js';
import { aiReady, writeNotes, aiError } from './ai.js';
import { createLive } from './live.js';
import { createStage } from './scene.js';

/* ================= stage ================= */
let stage = null;
const getStage = () => stage;
const root = document.documentElement, canvas = $('#stage');
function skinColors() {
  const c = getComputedStyle(root), v = n => c.getPropertyValue('--' + n).trim();
  return { cap: v('k-cap'), mod: v('k-mod'), case: v('k-case'), legend: v('k-legend'), accent: v('ac'), bad: v('k-bad'), cool: v('k-cool'), light: v('light') === '1' };
}
function applySkin() {
  const t = root.dataset.theme, dark = t ? t === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
  root.dataset.skin = settings.skin === 'auto' ? dark ? 'chalk' : 'leaf' : settings.skin;
  stage?.setSkin(skinColors());
}
function applyMotion() {
  root.dataset.motion = settings.motion; stage?.setCalm(settings.motion !== 'full');
  canvas.hidden = settings.motion === 'off' || !stage;
}
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applySkin);
const themeWatch = new MutationObserver(applySkin); themeWatch.observe(root, { attributes: true, attributeFilter: ['data-theme'] });
applySkin();
try { stage = createStage(canvas, { reduced: settings.motion !== 'full' }); } catch { root.dataset.nogl = ''; } // no WebGL: everything else still works
applySkin(); applyMotion();

/* ================= navigation ================= */
const VIEWS = ['notes', 'type', 'live', 'test', 'progress'];
let view = '';
function go(v, { quiet } = {}) {
  if (!VIEWS.includes(v) || (v === 'type' && !lecture)) v = 'notes';
  if (view === 'live' && v !== 'live') live.leave();
  if (view === 'type') lect.stop(); if (view === 'test') free.stop();
  view = v; document.body.dataset.view = v;
  for (const x of VIEWS) $('#v-' + x).hidden = x !== v;
  document.querySelectorAll('nav [data-go]').forEach(b => { const on = b.dataset.go === v || (v === 'type' && b.dataset.go === 'notes'); on ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'); });
  $(`#v-${v} .slot`)?.append(canvas);
  stage?.setNext(null); stage?.setHeat(null); stage?.release(); stage?.setMood('idle');
  if (!quiet && location.hash.slice(1) !== v) location.hash = v;
  scrollTo(0, 0);
  if (v === 'notes') { drawLibrary(); drawDeck(); } else if (v === 'type') loadSlide(slideAt); else if (v === 'live') live.enter(); else if (v === 'test') newTest(); else drawProgress();
}
document.addEventListener('click', e => { const b = e.target.closest('[data-go]'); if (b) { e.preventDefault(); go(b.dataset.go); } });
addEventListener('hashchange', () => { const v = location.hash.slice(1) || 'notes'; if (v !== view && VIEWS.includes(v)) go(v, { quiet: true }); });

/* ================= shared typing feedback ================= */
function hit(ch, ok) { stage?.press(ch, ok); keySound(settings.sound, { ok, space: ch === ' ' }); }
// any ordinary text box also drives the monkey
document.addEventListener('input', e => {
  if (!e.target.matches('textarea, input[type=text]:not(.catch)')) return;
  if (/^delete/.test(e.inputType || '')) hit('back', true);
  else if (e.inputType === 'insertLineBreak' || (e.inputType === 'insertText' && e.data == null)) hit('\n', true);
  else if (e.data && e.data.length < 3) hit(e.data.at(-1), true);
});
const num = (value, label, id) => el('div', { class: 'num' }, el('b', id ? { id } : {}, String(value)), el('span', {}, label));
const signed = n => (n > 0 ? '+' : n < 0 ? '\u2212' : '') + Math.abs(n);
function streakLook(n) { root.style.setProperty('--heat', Math.min(1, n / 60).toFixed(2)); }

function resultBody(run, stats, { extra = [], ref } = {}) {
  const pts = run.series().map(p => ({ x: formatClock(p.t), y: p.wpm, errors: p.errors, note: p.errors ? plural(p.errors, 'slip') : '' })), missed = run.missedWords();
  return [
    el('div', { class: 'nums' }, num(stats.wpm, 'words per minute'), num(stats.acc + '%', 'accuracy'), num(formatClock(stats.secs), 'time'), num(stats.streak, 'best streak'), num(stats.consistency + '%', 'consistency'), ...extra),
    ...(pts.length > 2 ? [lineChart(pts, { label: 'Speed through the run' + (pts.some(p => p.errors) ? ', with a cross where you slipped' : ''), ref, xLabels: 'Time', height: 150 })] : []),
    ...(missed.length ? [el('p', { class: 'missed' }, el('span', {}, 'Missed: '), ...missed.slice(0, 14).map(w => el('mark', {}, w)))] : []),
  ];
}
const heatFrom = (keys, min = 3) => { const m = {}; for (const [k, [a, b]] of Object.entries(keys)) if (a + b >= min) m[k] = Math.min(1, b / (a + b) * 4); return m; };
/** Focus after a beat, so the last fast keystrokes do not press the button. */
const focusSoon = b => setTimeout(() => { if (b.isConnected && document.activeElement?.matches('body, .catch')) b.focus(); }, 450);

/* ================= notes: write or paste a lecture ================= */
const box = $('#source'), nameBox = $('#lecture-title'), msg = t => { $('#msg').textContent = t; };
let deckData = null, editing = null, isDemo = true;
{ const d = draft.get('notes'); if (d) { box.value = d.text || ''; nameBox.value = d.title || ''; editing = library.all().find(l => l.id === d.editing) || null; } }
$('#file').accept = ACCEPT;

function readBox() {
  isDemo = !box.value.trim(); deckData = normalise(isDemo ? DEMO : parseLecture(box.value));
  if (!isDemo && nameBox.value.trim()) deckData.title = nameBox.value.trim();
  if (!nameBox.value.trim()) nameBox.placeholder = isDemo ? 'Lecture title' : deckData.title;
}
function drawDeck() {
  readBox(); const { slides } = deckData, words = slides.reduce((a, s) => a + countWords(s.text), 0), pace = Math.max(20, history.average() || 40);
  $('#deck-head').textContent = isDemo ? 'Demo lecture: how CPU caches work' : slides.length ? `${plural(slides.length, 'slide')}, ${plural(words, 'word')}, about ${plural(Math.max(1, Math.round(words / pace)), 'minute')} at ${pace} wpm` : 'No words to type yet';
  $('#deck-sub').textContent = isDemo ? 'Pick a slide to try it, or paste your own lecture above.' : 'This updates as you type. Pick a slide to start from it.';
  const deck = $('#deck'), had = deck.children.length;
  deck.replaceChildren(...slides.slice(0, 60).map((s, i) => el('button', { class: 'card' + (i >= had ? ' new' : ''), style: `--i:${i % 12}`, onclick: () => start(i) },
    el('span', { class: 'when' }, s.time || (s.slide ? 'Slide ' + s.slide : String(i + 1))), el('b', {}, s.title), el('span', { class: 'body' }, s.text))));
  if (slides.length > 60) deck.append(el('p', { class: 'more' }, `and ${slides.length - 60} more`));
  $('#start').textContent = isDemo ? 'Type the demo' : editing ? 'Save and type' : 'Start typing'; $('#start').disabled = !slides.length;
  $('#ai').disabled = isDemo; $('#clear').hidden = isDemo && !nameBox.value; $('#editing').hidden = !editing; if (editing) $('#editing').textContent = `Editing "${editing.title}"`;
}
let deckTimer; const deckSoon = () => { clearTimeout(deckTimer); deckTimer = setTimeout(() => { drawDeck(); keepDraft(); }, 140); };
const keepDraft = () => draft.set('notes', { text: box.value.length < 1e6 ? box.value : '', title: nameBox.value, editing: editing?.id });
box.addEventListener('input', deckSoon); nameBox.addEventListener('input', deckSoon);
const setBox = (text, title = '') => { box.value = text; nameBox.value = title; drawDeck(); keepDraft(); };

function start(at = 0) {
  readBox(); if (!deckData.slides.length) return msg('Paste or type some notes first.');
  const sig = JSON.stringify(deckData.slides.map(s => s.text)) + deckData.title;
  let lec;
  if (editing) { lec = editing; const old = lec.slides.map(s => s.text), res = {}; deckData.slides.forEach((s, i) => { const j = old.indexOf(s.text); if (j >= 0 && lec.results[j]) res[i] = lec.results[j]; }); Object.assign(lec, deckData, { results: res }); library.touch(lec); }
  else if (isDemo) lec = { id: 'demo', results: {}, ...deckData };
  else lec = library.all().find(l => JSON.stringify(l.slides.map(s => s.text)) + l.title === sig) || library.add(deckData);
  openLecture(lec, at);
}
$('#start').onclick = () => start(0);
$('#clear').onclick = () => { const old = [box.value, nameBox.value, editing]; editing = null; setBox(''); msg(''); toast('Cleared', 'Undo', () => { editing = old[2]; setBox(old[0], old[1]); }); box.focus(); };

aiReady.then(s => { $('#ai').hidden = !s; });
let job = null;
$('#ai').onclick = async () => {
  if (job) return job.abort();
  const raw = box.value.trim(); if (!raw) return;
  job = new AbortController(); $('#ai').textContent = 'Stop';
  try {
    const d = normalise(await writeNotes(raw, { progress: t => msg(t + '. This can take a minute.'), signal: job.signal }));
    if (!d.slides.length) throw Error('empty');
    if (nameBox.value.trim()) d.title = nameBox.value.trim();
    const old = [box.value, nameBox.value]; setBox(toMarkdown(d), d.title); msg(''); toast('Notes written. Check them before you rely on them.', 'Undo', () => setBox(...old));
  } catch (e) { const why = aiError(e); msg(why === 'Stopped.' ? why : `${why}, so your text is split into slides as it is. You can still type it.`); }
  job = null; $('#ai').textContent = 'Write notes with AI';
};

async function addFiles(files) {
  for (const f of files) {
    try { const t = await readFile(f, x => msg(x + '...')); setBox((box.value.trim() ? box.value.trimEnd() + '\n\n' : '') + t, nameBox.value); msg(`Added ${f.name}.`); }
    catch (e) { msg(e.message || `Could not read ${f.name}.`); }
  }
}
$('#open').onclick = () => $('#file').click();
$('#file').onchange = e => { const f = [...e.target.files]; e.target.value = ''; addFiles(f); };
let drags = 0; const isFiles = e => [...(e.dataTransfer?.types || [])].includes('Files');
addEventListener('dragenter', e => { if (isFiles(e)) { drags++; document.body.classList.add('drop'); } });
addEventListener('dragleave', e => { if (isFiles(e) && --drags <= 0) { drags = 0; document.body.classList.remove('drop'); } });
addEventListener('dragover', e => { if (isFiles(e)) e.preventDefault(); });
addEventListener('drop', e => { if (!isFiles(e)) return; e.preventDefault(); drags = 0; document.body.classList.remove('drop'); const f = [...e.dataTransfer.files]; go('notes'); addFiles(f); });

function drawLibrary() {
  const all = library.all(); $('#shelf').hidden = !all.length;
  $('#lib').replaceChildren(...all.map(l => {
    const p = lectureProgress(l), next = Math.max(0, l.slides.findIndex((_, i) => !l.results[i]));
    return el('li', {},
      el('button', { class: 'open', onclick: () => openLecture(l, next) }, el('b', {}, l.title), el('span', {}, p.done ? `${p.done} of ${plural(l.slides.length, 'slide')} typed, ${p.wpm} wpm, ${p.acc}%` : `${plural(l.slides.length, 'slide')}, not started`), el('i', { class: 'meter', style: `--p:${p.done / l.slides.length}` })),
      el('button', { class: 'quiet', 'aria-label': `Edit ${l.title}`, onclick: () => { editing = l; setBox(toMarkdown(l), l.title); scrollTo({ top: 0, behavior: 'smooth' }); box.focus({ preventScroll: true }); } }, 'Edit'),
      el('button', { class: 'quiet', 'aria-label': `Delete ${l.title}`, onclick: () => { const i = library.all().indexOf(l); library.remove(l); if (editing === l) { editing = null; drawDeck(); keepDraft(); } if (lecture === l) lecture = null; drawLibrary(); toast(`Deleted "${l.title}"`, 'Undo', () => { library.restore(l, i); drawLibrary(); }); } }, 'Delete'));
  }));
}

/* ================= typing a lecture ================= */
let lecture = null, slideAt = 0, clockDone = false;
const persist = () => { if (lecture && lecture.id !== 'demo') library.touch(lecture); };
function openLecture(l, at = 0) { lecture = l; slideAt = Math.min(at, l.slides.length - 1); if (l.id !== 'demo') library.touch(l); go('type'); }

const lect = new Typist($('#words'), {
  key: hit,
  tick(i) {
    $('#t-wpm').textContent = i.stats.wpm; $('#t-acc').textContent = i.stats.acc + '%'; $('#t-streak').textContent = i.streak; streakLook(i.streak);
    const on = lect.pace > 0, going = i.started || lect.clock;
    $('#t-ahead').textContent = on && going ? signed(i.ahead) : '0'; $('#t-ahead').parentElement.hidden = !on;
    $('#t-ahead-l').textContent = i.ahead < 0 ? 'words behind' : 'words ahead';
    $('#track').style.setProperty('--you', i.progress); $('#track').style.setProperty('--them', on && going ? i.paced : 0);
    if (settings.guide) stage?.setNext(lect.run.over ? null : i.next);
    if (lect.clock) { // the lecture moves on whether or not you have finished
      const left = slideSecs() - i.clock; $('#t-left').textContent = left > 0 ? `Lecturer moves on in ${formatClock(Math.ceil(left))}` : '';
      if (left <= 0 && !clockDone) { clockDone = true; if (!lect.run.over) { lect.run.finish(performance.now()); lect.end(); } step(1); }
    }
  },
  end(run, stats) { finishSlide(run, stats); },
});
const slideSecs = () => { const s = lecture.slides[slideAt]; return s.win || s.text.length / 5 / 130 * 60; };
function paceNow() {
  const p = settings.pace, s = lecture.slides[slideAt];
  if (settings.clocked) return lecturerPace(s, { clocked: true });
  return p === 'off' ? 0 : p === 'lec' ? lecturerPace(s) : p === 'avg' ? history.average() || 40 : +p || 130;
}
function loadSlide(i) {
  clockDone = false; slideAt = i; const s = lecture.slides[i];
  $('#t-title').textContent = s.title; $('#t-lecture').textContent = lecture.title; $('#t-left').textContent = '';
  $('#t-where').textContent = [`Slide ${i + 1} of ${lecture.slides.length}`, s.slide && `deck slide ${s.slide}`, s.time && `lecture time ${s.time}`].filter(Boolean).join(', ');
  $('#t-result').hidden = true; $('#words').hidden = false; $('#t-hud').hidden = false; $('#track').hidden = false; $('#board').hidden = false; $('#t-summary').hidden = true;
  stage?.setHeat(null); stage?.release(); stage?.setMood('idle');
  lect.load(s.text, { ignoreCase: settings.ignoreCase, recall: settings.recall, pace: paceNow(), clock: settings.clocked });
  const b = $('#board'); b.classList.remove('flip'); void b.offsetWidth; b.classList.add('flip');
  strip(); lect.focus();
}
function strip() {
  $('#strip').replaceChildren(...lecture.slides.map((s, i) => { const r = lecture.results[i]; return el('button', { class: 'frame' + (r ? ' done' : ''), 'aria-current': i === slideAt ? 'true' : null, style: `--d:${Math.max(-2, Math.min(2, i - slideAt))}`, onclick: () => loadSlide(i) }, el('span', {}, s.time || String(i + 1)), el('b', {}, s.title), el('em', {}, r ? `${r.wpm} wpm` : '')); }));
  const c = $('#strip').children[slideAt], p = $('#strip'); p.scrollTo({ left: c.offsetLeft - p.clientWidth / 2 + c.offsetWidth / 2, behavior: settings.motion === 'full' ? 'smooth' : 'auto' });
}
function finishSlide(run, stats) {
  const s = lecture.slides[slideAt], first = !lecture.results[slideAt], pace = lect.pace; let record = false;
  if (run.hits + run.misses >= 5) {
    const old = lecture.results[slideAt]; lecture.results[slideAt] = { wpm: stats.wpm, acc: stats.acc, best: Math.max(old?.best || 0, stats.wpm) }; persist();
    record = history.add('slide', s.title, stats, run.keys);
  }
  strip(); chime(settings.sound); stage?.setNext(null);
  const last = slideAt === lecture.slides.length - 1, all = lecture.slides.every((_, i) => lecture.results[i]);
  stage?.cheer(last && all && first); stage?.setHeat(heatFrom(run.keys));
  const next = el('button', { class: 'go', onclick: () => step(1) }, last ? 'See summary' : 'Next slide'), missed = run.missedWords();
  $('#words').hidden = true; $('#t-hud').hidden = true; $('#track').hidden = true;
  const r = $('#t-result'); r.hidden = false;
  r.replaceChildren(el('h2', {}, record ? 'Your fastest slide yet' : pace && stats.wpm >= pace ? 'You kept up with the lecturer' : 'Slide typed'),
    ...resultBody(run, stats, { ref: pace ? { y: Math.round(pace), label: settings.pace === 'lec' || settings.clocked ? 'lecturer' : 'pace' } : null }),
    el('div', { class: 'row' }, next, el('button', { onclick: () => loadSlide(slideAt) }, 'Type it again'),
      missed.length ? el('button', { onclick: () => practise(missed) }, `Practise ${plural(missed.length, 'missed word')}`) : null,
      settings.recall === 'off' ? el('button', { onclick: () => { settings.recall = 'key'; syncOptions(); saveSettings(); loadSlide(slideAt); } }, 'Now from memory') : null));
  if (!settings.clocked) focusSoon(next);
}
function step(d) { const i = slideAt + d; if (i >= lecture.slides.length) summary(); else if (i >= 0) loadSlide(i); }
function summary() {
  lect.stop(); const p = lectureProgress(lecture), n = lecture.slides.length, full = p.done === n;
  $('#board').hidden = true; $('#t-hud').hidden = true; const e = $('#t-summary'); e.hidden = false; $('#t-title').textContent = full ? 'Lecture complete' : 'Where you are'; $('#t-where').textContent = `${p.done} of ${plural(n, 'slide')} typed`; $('#t-left').textContent = '';
  if (full) { stage?.setMood('grad'); stage?.cheer(true); }
  const max = Math.max(1, ...Object.values(lecture.results).map(r => r.wpm)), todo = lecture.slides.findIndex((_, i) => !lecture.results[i]);
  const cp = el('button', { onclick: async () => toast(await copy(toMarkdown(lecture)) ? 'Notes copied' : 'Copying was blocked. Select the notes below instead.') }, 'Copy notes');
  const sv = el('button', { onclick: async () => { if (!await saveFile(lecture.title, toMarkdown(lecture))) toast('The file was not saved. Copy the notes instead.'); } }, 'Save as file');
  const main = todo >= 0 ? el('button', { class: 'go', onclick: () => loadSlide(todo) }, 'Type the rest') : el('button', { class: 'go', onclick: () => { settings.recall = settings.recall === 'off' ? 'key' : 'first'; syncOptions(); saveSettings(); loadSlide(0); } }, 'Again, from memory');
  e.replaceChildren(el('div', { class: 'nums' }, num(p.wpm, 'average wpm'), num(p.acc + '%', 'average accuracy'), num(`${p.done}/${n}`, 'slides typed')),
    el('ul', { class: 'bars', 'aria-label': 'Speed on each slide, in words per minute' }, ...lecture.slides.map((s, i) => { const r = lecture.results[i]; return el('li', {}, el('button', { onclick: () => loadSlide(i), title: r ? `${r.wpm} wpm, ${r.acc}% accuracy, best ${r.best}` : 'Not typed yet' }, el('span', {}, s.title), el('i', { style: `--w:${r ? r.wpm / max : 0}` }), el('b', {}, r ? String(r.wpm) : 'to do'))); })),
    el('div', { class: 'row' }, main, cp, sv, el('button', { 'data-go': 'notes' }, 'Back to lectures')),
    el('details', {}, el('summary', {}, 'Read the notes'), ...lecture.slides.flatMap(s => [el('h3', {}, s.title), ...s.notes.map(x => el('p', {}, x))])));
  if (window.claude?.use) { sv.hidden = true; window.claude.use('downloads').then(d => { sv.hidden = !d; }).catch(() => {}); }
  strip(); focusSoon(main);
}
function syncOptions() { $('#o-pace').value = settings.pace; $('#o-recall').value = settings.recall; $('#o-clock').checked = settings.clocked; $('#o-case').checked = settings.ignoreCase; $('#o-guide').checked = settings.guide; $('#o-pace').disabled = settings.clocked; }
$('#options').addEventListener('change', () => {
  Object.assign(settings, { pace: $('#o-pace').value, recall: $('#o-recall').value, clocked: $('#o-clock').checked, ignoreCase: $('#o-case').checked, guide: $('#o-guide').checked });
  saveSettings(); syncOptions(); if (!settings.guide) stage?.setNext(null); if (lecture) loadSlide(slideAt);
});
syncOptions();

/* ================= typing test ================= */
const T = settings.test; let by = '', practice = null;
const free = new Typist($('#f-words'), {
  key: hit,
  tick(i) {
    $('#f-wpm').textContent = i.stats.wpm; $('#f-acc').textContent = i.stats.acc + '%'; $('#f-streak').textContent = i.streak; streakLook(i.streak);
    $('#f-left').textContent = T.mode === 'time' && !practice ? Math.ceil(i.left) : `${free.run.at + (free.run.over ? 1 : 0)}/${free.run.words.length}`; $('#f-left-l').textContent = T.mode === 'time' && !practice ? 'seconds left' : 'words';
    if (settings.guide) stage?.setNext(free.run.over ? null : i.next);
  },
  end(run, stats) {
    const label = practice ? 'Practice' : T.mode === 'time' ? `${T.time} seconds` : T.mode === 'words' ? `${T.words} words` : T.mode === 'quote' ? 'Quote' : 'Weak keys';
    const record = run.hits + run.misses >= 5 && history.add(practice ? 'practice' : T.mode === 'time' ? 'time' + T.time : T.mode === 'words' ? 'words' + T.words : T.mode, label, stats, run.keys);
    chime(settings.sound); stage?.setNext(null); stage?.cheer(record); stage?.setHeat(heatFrom(run.keys));
    $('#f-words').hidden = true; $('#f-hud').hidden = true; const again = el('button', { class: 'go', onclick: () => { practice = null; newTest(); } }, 'New test'), r = $('#f-result'), missed = run.missedWords(); r.hidden = false;
    r.replaceChildren(el('h2', {}, record ? 'New personal best' : by ? by : label), ...resultBody(run, stats), el('div', { class: 'row' }, again, el('button', { onclick: () => newTest(run.words.filter(w => w.done || !free.refill).map(w => w.chars.join('')).join(' ')) }, 'Same words again'), missed.length ? el('button', { onclick: () => practise(missed) }, `Practise ${plural(missed.length, 'missed word')}`) : null));
    focusSoon(again);
  },
});
function practise(words) { practice = Array.from({ length: 4 }, () => [...words].sort(() => Math.random() - .5)).flat().slice(0, 40).join(' '); if (view === 'test') newTest(); else go('test'); }
function newTest(same) {
  by = ''; let text, limit = 0, refill = null; const o = { punct: T.punct, nums: T.nums };
  if (practice) text = practice;
  else if (T.mode === 'time') { limit = T.time; refill = () => randomWords(60, o); text = randomWords(90, o); }
  else if (T.mode === 'words') text = randomWords(T.words, o);
  else if (T.mode === 'quote') { const q = quote(); text = q.text; by = q.by; }
  else text = weakWords(30, history.weakest().map(k => k.key), o);
  if (typeof same === 'string') text = same;
  $('#f-by').textContent = practice ? 'The words you missed, four times over' : by || (T.mode === 'weak' ? history.weakest().length ? `Words heavy in ${history.weakest(5).map(k => k.key).join(' ')}` : 'Type a few tests first and this will target the keys you miss. Common words for now.' : '');
  $('#f-words').hidden = false; $('#f-hud').hidden = false; $('#f-result').hidden = true; stage?.setHeat(null); stage?.release();
  free.load(text, { limit, refill, ignoreCase: false }); drawModes(); free.focus();
}
function drawModes() {
  const b = (label, on, f) => el('button', { 'aria-pressed': String(on), onclick: () => { practice = null; f(); saveSettings(); newTest(); } }, label);
  $('#modes').replaceChildren(
    el('div', { class: 'seg' }, ...[['time', 'Time'], ['words', 'Words'], ['quote', 'Quote'], ['weak', 'Weak keys']].map(([m, l]) => b(l, !practice && T.mode === m, () => { T.mode = m; }))),
    ...(T.mode === 'time' || T.mode === 'words' ? [el('div', { class: 'seg' }, ...(T.mode === 'time' ? [15, 30, 60, 120] : [10, 25, 50, 100]).map(n => b(String(n), T[T.mode] === n, () => { T[T.mode] = n; })))] : []),
    ...(T.mode !== 'quote' ? [el('div', { class: 'seg' }, b('Punctuation', T.punct, () => { T.punct = !T.punct; }), b('Numbers', T.nums, () => { T.nums = !T.nums; }))] : []));
}

/* ================= keys while typing ================= */
document.addEventListener('keydown', e => {
  if (e.isComposing || $('#settings').open) return;
  const t = view === 'type' ? lect : view === 'test' ? free : null; if (!t) return;
  const typing = document.activeElement === t.input;
  const live = t.run && !t.run.over && !t.root.hidden && t.root.offsetParent;
  if (e.key === 'Escape') { e.preventDefault(); // once to restart; with nothing typed, once more lets the keyboard leave the text
    if (typing && live && !t.run.started) { t.input.blur(); (view === 'type' ? $('#o-pace') : $('#modes button')).focus(); } else if (view === 'type') loadSlide(slideAt); else newTest(); return; }
  if (!typing) {
    if (live && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey && !document.activeElement?.matches('button, select, input, textarea, summary, a, svg')) t.focus();
    return;
  }
  if (e.key === 'Tab') { e.preventDefault(); if (view === 'type') step(e.shiftKey ? -1 : 1); else { practice = null; newTest(); } }
});

/* ================= progress ================= */
function drawProgress() {
  const h = history.all(), out = $('#p-body'), weak = history.weakest(10);
  if (!h.length) { out.replaceChildren(el('p', { class: 'lead' }, 'Your speed, accuracy and trouble keys build up here as you type.'), el('div', { class: 'row' }, el('button', { class: 'go', 'data-go': 'test' }, 'Take a typing test'), el('button', { 'data-go': 'notes' }, 'Type a lecture'))); return; }
  const mins = Math.round(h.reduce((a, x) => a + x.secs, 0) / 60), recent = h.slice(-60), day = t => new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  out.replaceChildren(
    el('div', { class: 'nums' }, num(history.average(), 'wpm, last 10 runs'), num(Math.max(...h.map(x => x.wpm)), 'best wpm'), num(Math.round(h.slice(-10).reduce((a, x) => a + x.acc, 0) / Math.min(10, h.length)) + '%', 'accuracy, last 10'), num(h.length, 'runs'), num(mins < 1 ? '<1' : mins, 'minutes typed')),
    ...(recent.length > 1 ? [lineChart(recent.map(x => ({ x: day(x.at), y: x.wpm, note: `${x.label}, ${x.acc}%` })), { label: 'Speed, run by run', xLabels: 'Date', height: 220 })] : []),
    el('section', {}, el('h2', {}, 'Keys you miss most'), weak.length ? el('ul', { class: 'bars keys' }, ...weak.map(k => el('li', {}, el('span', { class: 'cap' }, k.key), el('i', { style: `--w:${k.miss / weak[0].miss}` }), el('b', {}, Math.round(k.miss * 100) + '%')))) : el('p', { class: 'dim' }, 'Nothing stands out yet. Keep typing.'),
      el('div', { class: 'row' }, weak.length ? el('button', { class: 'go', onclick: () => { practice = null; T.mode = 'weak'; saveSettings(); go('test'); } }, 'Practise these keys') : null, el('button', { class: 'quiet', id: 'wipe', onclick: e => { const b = e.target; if (b.dataset.sure) { history.clear(); drawProgress(); toast('Progress erased'); } else { b.dataset.sure = 1; b.textContent = 'Erase it all? This cannot be undone'; setTimeout(() => { if (b.isConnected) { delete b.dataset.sure; b.textContent = 'Erase progress'; } }, 4000); } } }, 'Erase progress'))));
  stage?.setHeat(heatFrom(history.keys(), 8));
}

/* ================= settings ================= */
const dlg = $('#settings');
const showSettings = () => {
  dlg.querySelectorAll('input[type=radio]').forEach(r => { r.checked = settings[r.name] === r.value; });
  $('#s-complete').checked = settings.completeOn; $('#s-short').checked = settings.shorthandOn; $('#s-list').value = settings.shorthand; dlg.showModal();
};
$('#open-settings').onclick = showSettings; dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(); });
dlg.addEventListener('input', e => {
  const t = e.target; if (t.type === 'radio') settings[t.name] = t.value;
  settings.completeOn = $('#s-complete').checked; settings.shorthandOn = $('#s-short').checked; settings.shorthand = $('#s-list').value;
  saveSettings(); applySkin(); applyMotion(); if (t.name === 'sound') keySound(settings.sound);
});
dlg.addEventListener('close', () => { if (view === 'type' && !lect.run.over) lect.focus(); else if (view === 'test' && !free.run.over) free.focus(); });

/* ================= go ================= */
const live = createLive({ stage: getStage, open: l => openLecture(l, 0) });
drawDeck(); drawLibrary();
go(VIEWS.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'notes', { quiet: true });
