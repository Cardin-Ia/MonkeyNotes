// Live: take notes during a real lecture, with captions, completion and a time on every line.
import { $, el, copy, saveFile, toast } from './dom.js';
import { Vocabulary, expand, readShorthand, restamp } from './assist.js';
import { formatClock, countWords, plural } from './text.js';
import { liveToText, normalise, parseLecture } from './parse.js';
import { draft, library, settings } from './store.js';

const Speech = window.SpeechRecognition || window.webkitSpeechRecognition;

export function createLive({ stage, open }) {
  const ta = $('#notes'), mirror = $('#mirror'), list = $('#heard'), title = $('#live-title');
  let s = { title: '', text: '', times: [], heard: [], secs: 0, ...draft.get('live') };
  let lines = s.text.split('\n'), startedAt = 0, vocab = new Vocabulary(), tail = '', swap = null, skip = '', busy = false, rec = null, wants = false, interim = '', deck = null, page = 0;

  const clock = () => s.secs + (startedAt ? (Date.now() - startedAt) / 1000 : 0);
  const save = () => { draft.set('live', { ...s, secs: Math.round(clock()) }); };
  let saveTimer; const saveSoon = () => { clearTimeout(saveTimer); saveTimer = setTimeout(save, 400); };

  /* ---- clock ---- */
  function runClock(on) {
    if (on && !startedAt) startedAt = Date.now(); else if (!on && startedAt) { s.secs = clock(); startedAt = 0; }
    $('#live-run').textContent = on ? 'Pause clock' : s.secs ? 'Resume clock' : 'Start clock'; showClock(); save();
  }
  const showClock = () => { $('#live-clock').textContent = formatClock(clock()); };
  setInterval(() => { if (startedAt) showClock(); }, 500);

  /* ---- editor ---- */
  function type(from, to, text) { // keeps the browser's own undo working
    ta.focus(); ta.setSelectionRange(from, to);
    if (from === to && !text) return;
    if (!(text ? document.execCommand('insertText', false, text) : document.execCommand('delete'))) { ta.setRangeText(text, from, to, 'end'); ta.dispatchEvent(new Event('input', { bubbles: true })); }
  }
  function draw() {
    const caret = ta.selectionStart, atEnd = ta.selectionEnd === caret && (caret === ta.value.length || ta.value[caret] === '\n');
    const word = /[\p{L}\p{N}'-]+$/u.exec(ta.value.slice(0, caret))?.[0] || '';
    tail = settings.completeOn && atEnd && document.activeElement === ta ? vocab.complete(word) : '';
    let pos = 0;
    mirror.replaceChildren(...lines.map((l, i) => {
      const kind = /^#{1,6}\s/.test(l) ? 'h' : /^\s*[-*]?\s*\?/.test(l) ? 'q' : /^\s*[-*]?\s*!/.test(l) ? 'k' : '';
      const n = el('div', { class: 'ln ' + kind, 'data-t': s.times[i] != null ? formatClock(s.times[i]) : '' }, l || '\u200b');
      if (tail && caret === pos + l.length) n.append(el('span', { class: 'gh' }, tail));
      pos += l.length + 1; return n;
    }));
    $('#live-count').textContent = plural(countWords(ta.value), 'word');
    $('#live-tip').textContent = tail ? `Tab completes "${word}${tail}"` : 'Start a line with # for a topic, ? for a question, ! for a key point';
  }
  ta.addEventListener('input', e => {
    if (!startedAt && ta.value.trim() && !s.secs) runClock(true);
    const next = ta.value.split('\n'); s.times = restamp(lines, s.times, next, Math.round(clock())); lines = next; s.text = ta.value;
    if (!busy && /^insert(Text|CompositionText)$/.test(e.inputType) && settings.shorthandOn && /[\s,;:]$/.test(e.data || '')) {
      const caret = ta.selectionStart, x = expand(ta.value, caret, readShorthand(settings.shorthand));
      if (x && skip !== x.was + x.from) { busy = true; type(x.from, x.to, x.text); busy = false; const end = x.from + x.text.length + 1; ta.setSelectionRange(end, end); swap = { ...x, end }; draw(); return; }
      if (/\s/.test(e.data)) { const w = /(\S+)\s$/.exec(ta.value.slice(0, caret)); if (w) vocab.learn(w[1]); }
    }
    if (!busy) swap = null;
    draw(); saveSoon();
  });
  ta.addEventListener('keydown', e => {
    if (e.key === 'Tab' && !e.shiftKey && tail) { e.preventDefault(); const c = ta.selectionStart; type(c, c, tail + ' '); }
    else if (e.key === 'Backspace' && swap && ta.selectionStart === swap.end && ta.selectionEnd === swap.end) {
      e.preventDefault(); const x = swap; swap = null; skip = x.was + x.from; busy = true; type(x.from, x.end - 1, x.was); busy = false; const end = x.from + x.was.length + 1; ta.setSelectionRange(end, end); draw();
    } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); catchUp(); }
    else if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      const c = ta.selectionStart, from = ta.value.lastIndexOf('\n', c - 1) + 1, line = ta.value.slice(from, c), m = /^(\s*[-*]\s+)(.*)$/.exec(line);
      if (m && ta.selectionEnd === c) { e.preventDefault(); if (m[2].trim()) type(c, c, '\n' + m[1]); else type(from, c, ''); }
    }
  });
  for (const ev of ['keyup', 'click', 'focus', 'blur']) ta.addEventListener(ev, draw);
  title.addEventListener('input', () => { s.title = title.value; saveSoon(); });

  function append(text) {
    const v = ta.value, c = ta.selectionStart === ta.selectionEnd ? ta.selectionStart : v.length, end = v.indexOf('\n', c) < 0 ? v.length : v.indexOf('\n', c);
    const from = v.lastIndexOf('\n', end - 1) + 1, line = v.slice(from, end); // land on the caret's line when it is empty, else just below
    busy = true; if (/^\s*[-*]?\s*$/.test(line)) type(from, end, '- ' + text); else type(end, end, '\n- ' + text); busy = false;
    for (const ch of text.slice(0, 12)) stage()?.press(ch); draw();
  }

  /* ---- captions ---- */
  function drawHeard() {
    list.replaceChildren(...s.heard.slice(-60).map(h => el('button', { class: 'cue' + (h.used ? ' used' : ''), title: 'Add this to your notes', onclick: () => { h.used = true; append(h.text); drawHeard(); saveSoon(); } }, el('time', {}, formatClock(h.at)), el('span', {}, h.text))),
      ...(interim ? [el('p', { class: 'cue now' }, el('time', {}, formatClock(clock())), el('span', {}, interim))] : []));
    if (!list.children.length) list.append(el('p', { class: 'dim' }, wants ? 'Listening. Captions appear here as people speak.' : Speech ? 'Turn captions on and what your lecturer says appears here. Click a line to drop it into your notes.' : 'This browser has no speech captions (Chrome, Edge and Safari do). Notes, completion and the clock all work without them.'));
    list.scrollTop = list.scrollHeight; $('#catch').disabled = !s.heard.some(h => !h.used);
  }
  function catchUp() {
    const h = s.heard.filter(x => !x.used).at(-1); if (!h) return toast(s.heard.length ? 'Every caption so far is in your notes' : 'Nothing heard yet to add');
    h.used = true; append(h.text); drawHeard(); saveSoon();
  }
  function listen(on) {
    if (!on) { wants = false; interim = ''; rec?.stop(); rec = null; return heardState(); }
    wants = true; rec = new Speech(); rec.continuous = true; rec.interimResults = true; rec.lang = navigator.language || 'en-US';
    const me = rec;
    rec.onresult = e => {
      if (rec !== me) return; interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const t = e.results[i][0].transcript.trim(); if (!t) continue;
        if (e.results[i].isFinal) { s.heard.push({ at: Math.round(clock()), text: t[0].toUpperCase() + t.slice(1) }); if (s.heard.length > 1500) s.heard.shift(); vocab.learn(t, 2); saveSoon(); } else interim += t + ' ';
      }
      drawHeard();
    };
    rec.onerror = e => {
      const why = { 'not-allowed': 'Captions need the microphone, and access was refused here. Allow it in your browser, or keep typing without them.', 'service-not-allowed': 'Speech captions are not available in this view.', 'audio-capture': 'No microphone was found.', network: 'The caption service could not be reached.' }[e.error];
      if (why && rec === me) { wants = false; rec = null; toast(why); heardState(); }
    };
    // browsers end a session after a pause; carry on until told to stop
    rec.onend = () => { if (wants && rec === me) setTimeout(() => { if (wants && rec === me) try { me.start(); } catch { listen(false); } }, 250); };
    try { rec.start(); if (!startedAt) runClock(true); } catch { wants = false; rec = null; toast('Captions could not start.'); }
    heardState();
  }
  function heardState() { $('#mic').setAttribute('aria-pressed', wants); $('#mic').textContent = wants ? 'Stop captions' : 'Turn on captions'; stage()?.setMood(wants ? 'listen' : 'idle'); drawHeard(); }
  $('#mic').hidden = !Speech; $('#mic').onclick = () => listen(!wants); $('#catch').onclick = catchUp; $('#live-run').onclick = () => runClock(!startedAt);

  /* ---- slides alongside ---- */
  function fillDecks() {
    const sel = $('#follow'), was = deck?.id || '';
    sel.replaceChildren(el('option', { value: '' }, 'No slides'), ...library.all().map(l => el('option', { value: l.id }, l.title))); sel.value = was;
    sel.parentElement.hidden = !library.all().length;
  }
  function showPage(d = 0) {
    $('#side-slide').hidden = !deck; if (!deck) return;
    page = Math.max(0, Math.min(deck.slides.length - 1, page + d)); const x = deck.slides[page];
    $('#side-n').textContent = `${page + 1} of ${deck.slides.length}`; $('#side-title').textContent = x.title; $('#side-notes').replaceChildren(...x.notes.map(n => el('li', {}, n)));
  }
  $('#follow').onchange = e => { deck = library.all().find(l => l.id === e.target.value) || null; page = 0; deck?.slides.forEach(x => vocab.learn(x.title + ' ' + x.text, 3)); showPage(); };
  $('#side-prev').onclick = () => showPage(-1); $('#side-next').onclick = () => showPage(1);
  document.addEventListener('keydown', e => { if (!$('#v-live').hidden && deck && e.altKey && /^Arrow(Left|Right)$/.test(e.key)) { e.preventDefault(); showPage(e.key === 'ArrowLeft' ? -1 : 1); } });

  /* ---- finish ---- */
  const asText = () => liveToText(s.title.trim(), lines, s.times);
  $('#live-practice').onclick = () => {
    const raw = ta.value.trim() ? asText() : s.heard.map(h => `${formatClock(h.at)} ${h.text}`).join('\n');
    const data = normalise(parseLecture(raw)); if (!data.slides.length) return toast('Type a few notes first');
    data.title = s.title.trim() || 'Live notes, ' + new Date().toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
    listen(false); runClock(false); open(library.add(data));
  };
  const plain = () => `# ${s.title.trim() || 'Live notes'}\n\n` + lines.map((l, i) => l.trim() && s.times[i] != null ? /^#/.test(l) ? `#${l} (${formatClock(s.times[i])})` : l : l).join('\n') + '\n';
  $('#live-copy').onclick = async () => toast(await copy(plain()) ? 'Notes copied' : 'Copying was blocked. Select the text and copy it yourself.');
  $('#live-save').onclick = async () => { if (!await saveFile(s.title.trim() || 'Live notes', plain())) toast('The file was not saved. Copy the notes instead.'); };
  if (window.claude?.use) { $('#live-save').hidden = true; window.claude.use('downloads').then(d => { $('#live-save').hidden = !d; }).catch(() => {}); }
  $('#live-clear').onclick = () => {
    if (!ta.value.trim() && !s.heard.length) return;
    const old = { ...s, secs: clock() }; listen(false); startedAt = 0; load({ title: '', text: '', times: [], heard: [], secs: 0 }); toast('Notes cleared', 'Undo', () => load(old));
  };

  function load(next) {
    s = next; ta.value = s.text; title.value = s.title; lines = s.text.split('\n'); vocab = new Vocabulary(); vocab.learn(s.text); s.heard.forEach(h => vocab.learn(h.text, 2)); deck?.slides.forEach(x => vocab.learn(x.title + ' ' + x.text, 3));
    runClock(false); draw(); drawHeard();
  }
  addEventListener('pagehide', save); addEventListener('beforeunload', save);
  load(s); showPage();
  return { enter() { fillDecks(); draw(); heardState(); if (matchMedia('(hover:hover)').matches) ta.focus(); }, leave() { if (wants) toast('Captions are still running in Live', 'Stop', () => listen(false)); stage()?.setMood('idle'); }, draw };
}
