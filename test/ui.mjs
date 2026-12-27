// Drives the built page in a real browser. Needs Playwright: npm run build && npm run test:ui
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
const { chromium } = createRequire(import.meta.url)('playwright');
const url = 'file://' + fileURLToPath(new URL('../index.html', import.meta.url));
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined });

const cases = {
  async 'one slip costs one word, and backspace steps back'(p) {
    await p.click('#start'); await p.keyboard.type('Main memry is');
    assert.equal(await p.locator('#words .w.wrong').count(), 1); assert.equal(await p.locator('#words .w.right').count(), 1);
    for (let i = 0; i < 5; i++) await p.keyboard.press('Backspace'); // "is", back over the space, "ry"... then fix it
    await p.keyboard.type('ory is ');
    assert.equal(await p.locator('#words .w.wrong').count(), 0); assert.equal(await p.locator('#words .w.right').count(), 3);
  },
  async 'finish a slide, Enter goes on, Retry stays retry'(p) {
    await p.click('#start'); await p.keyboard.type((await p.textContent('#words-text')));
    await p.waitForSelector('#t-result:not([hidden])'); await p.waitForTimeout(600);
    await p.click('text=Type it again'); assert.equal(await p.textContent('#t-title'), 'Why caches exist');
    await p.keyboard.type((await p.textContent('#words-text'))); await p.waitForTimeout(600); await p.keyboard.press('Enter');
    assert.equal(await p.textContent('#t-title'), 'Locality');
    await p.keyboard.press('Shift+Tab'); assert.equal(await p.textContent('#t-title'), 'Why caches exist');
  },
  async 'Escape with nothing typed frees the keyboard'(p) {
    await p.click('#start'); await p.keyboard.type('Main '); await p.keyboard.press('Escape'); assert.equal(await p.locator('.w.right').count(), 0);
    await p.keyboard.press('Escape'); assert.equal(await p.evaluate(() => document.activeElement.id), 'o-pace');
  },
  async 'own text is saved, resumed, edited, deleted and restored; markup stays text'(p) {
    await p.fill('#source', '# One <img src=x onerror=window.bad=1>\nFirst words here.\n\n# Two\nSecond words here.');
    await p.waitForTimeout(250); assert.equal(await p.locator('.card').count(), 2);
    await p.click('#start'); await p.keyboard.type('First words here.'); await p.waitForTimeout(100); await p.reload();
    assert.match(await p.textContent('#lib'), /1 of 2 slides typed/); await p.click('.open'); assert.equal(await p.textContent('#t-title'), 'Two');
    await p.click('nav >> text=Lectures'); await p.click('#lib >> text=Edit'); await p.locator('#source').press('Control+End'); await p.keyboard.type(' More.');
    await p.waitForTimeout(250); await p.click('#start'); await p.click('nav >> text=Lectures'); assert.equal(await p.locator('#lib li').count(), 1);
    await p.click('#lib >> text=Delete'); assert.equal(await p.locator('#lib li').count(), 0); await p.click('text=Undo'); assert.equal(await p.locator('#lib li').count(), 1);
    assert.equal(await p.evaluate(() => window.bad), undefined);
  },
  async 'lectures from the first version carry over'(p) {
    await p.evaluate(() => { localStorage.clear(); localStorage.setItem('mn_lib', JSON.stringify([{ title: 'Old one', slides: [{ time: '0:00', title: 'A', notes: ['Hello there.'] }] }])); }); await p.reload();
    assert.match(await p.textContent('#lib'), /Old one/);
  },
  async 'live notes: shorthand, undoing it, completion, bullets, times, practice'(p) {
    await p.click('nav >> text=Live'); await p.click('#notes');
    await p.keyboard.type('- Mitochondria bc \n- w/ '); assert.equal(await p.inputValue('#notes'), '- Mitochondria because \n- - with ');
    await p.fill('#notes', ''); await p.keyboard.type('bc '); await p.keyboard.press('Backspace'); await p.keyboard.type('x'); assert.equal(await p.inputValue('#notes'), 'bc x');
    await p.fill('#notes', ''); await p.keyboard.type('Mitochondria work\nmitoc'); await p.keyboard.press('Tab'); assert.equal(await p.inputValue('#notes'), 'Mitochondria work\nmitochondria ');
    await p.fill('#notes', ''); await p.keyboard.type('- a\n\nplain'); assert.equal(await p.inputValue('#notes'), '- a\nplain');
    assert.match(await p.locator('.ln').first().getAttribute('data-t'), /^0:0\d$/);
    await p.reload(); assert.equal(await p.inputValue('#notes'), '- a\nplain');
    await p.click('#live-practice'); assert.equal(await p.locator('#v-type').isVisible(), true);
    await p.goBack(); await p.click('#live-clear'); assert.equal(await p.inputValue('#notes'), ''); await p.click('text=Undo'); assert.equal(await p.inputValue('#notes'), '- a\nplain');
  },
  async 'captions land in the list and in the notes'(p) {
    await p.evaluate(() => { window.webkitSpeechRecognition = window.SpeechRecognition = class { start() { window.rec = this; } stop() {} }; });
    // the constructor is read at load, so install it before the page scripts run
    await p.addInitScript(() => { window.SpeechRecognition = class { start() { window.rec = this; } stop() {} }; }); await p.reload();
    await p.click('nav >> text=Live'); await p.click('#mic');
    await p.evaluate(() => { const r = [{ transcript: 'osmosis moves water' }]; r.isFinal = true; window.rec.onresult({ resultIndex: 0, results: [r] }); });
    assert.match(await p.textContent('#heard'), /Osmosis moves water/); await p.click('#notes'); await p.keyboard.press('Control+Enter'); assert.equal(await p.inputValue('#notes'), '- Osmosis moves water');
    await p.evaluate(() => window.rec.onerror({ error: 'not-allowed' })); assert.equal(await p.getAttribute('#mic', 'aria-pressed'), 'false');
  },
  async 'typing test: timed run ends, words run ends, recall hides letters'(p) {
    await p.evaluate(() => localStorage.setItem('mn2_settings', JSON.stringify({ motion: 'off', test: { mode: 'time', time: 2, words: 10 } }))); await p.reload();
    await p.click('nav >> text=Typing test'); const words = (await p.textContent('#f-words-text')).split(' ').slice(0, 5).join(' '); await p.keyboard.type(words + ' ');
    await p.waitForSelector('#f-result:not([hidden])', { timeout: 5000 }); assert.match(await p.textContent('#f-result'), /0:02/);
    await p.click('#modes >> text=Words'); await p.click('#modes >> text=10 >> nth=0'); await p.keyboard.type(await p.textContent('#f-words-text')); assert.match(await p.textContent('#f-result'), /100%/);
    await p.click('nav >> text=Progress'); assert.equal(await p.locator('#p-body .chart').count(), 1);
    await p.click('nav >> text=Lectures'); await p.click('#start'); await p.selectOption('#o-recall', 'first'); assert.match(await p.textContent('.inner'), /^M___ m_____ i_ /);
  },
  async 'lecture clock moves on by itself'(p) {
    await p.fill('#source', '0:00 One two three.\n\n0:02 Four five six.\n\n0:30 Seven.'); await p.waitForTimeout(250); await p.click('#start'); await p.check('#o-clock');
    const before = await p.textContent('#t-title'); await p.waitForTimeout(2600); assert.notEqual(await p.textContent('#t-title'), before);
    assert.match(await p.textContent('#t-left'), /moves on in/);
  },
  async 'files: captions by picker, clear message for a wrong type'(p) {
    await p.setInputFiles('#file', { name: 'talk.srt', mimeType: 'text/plain', buffer: Buffer.from('1\n00:00:01,000 --> 00:00:02,000\nHello class.\n') }); await p.waitForTimeout(200);
    assert.match(await p.textContent('#deck'), /Hello class/);
    await p.setInputFiles('#file', { name: 'old.ppt', mimeType: 'application/octet-stream', buffer: Buffer.from('x') }); await p.waitForTimeout(100); assert.match(await p.textContent('#msg'), /Export it as PDF/);
  },
};
let failed = 0;
await Promise.all(Object.entries(cases).map(async ([name, run]) => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 850 } }), p = await ctx.newPage(), errors = []; p.setDefaultTimeout(8000);
  p.on('pageerror', e => errors.push(e.message)); await ctx.route(/^https?:/, r => r.abort());
  try {
    await p.goto(url); await p.evaluate(() => localStorage.setItem('mn2_settings', '{"motion":"off"}')); await p.reload();
    await run(p); assert.deepEqual(errors, []); console.log('ok   ' + name);
  } catch (e) { failed++; console.log('FAIL ' + name + '\n     ' + String(e.message).split('\n').slice(0, 6).join('\n     ')); }
  await ctx.close();
}));
await browser.close(); process.exit(failed ? 1 : 0);
