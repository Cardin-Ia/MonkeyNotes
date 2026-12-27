// Key sounds, synthesised so there is nothing to download.
let ctx = null, noise = null;

const PACKS = {
  soft:   { f: 900,  q: .8, len: .045, gain: .5,  body: 130, bodyGain: .35 },
  clicky: { f: 3200, q: 2.5, len: .02, gain: .55, body: 320, bodyGain: .12 },
  typewriter: { f: 2100, q: 1.2, len: .05, gain: .7, body: 190, bodyGain: .3 },
};

function ready() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return false;
    ctx = new AC();
    noise = ctx.createBuffer(1, ctx.sampleRate * .1, ctx.sampleRate);
    const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  return true;
}

function tone(freq, at, len, gain, type = 'sine') {
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.value = freq; g.gain.setValueAtTime(gain, at); g.gain.exponentialRampToValueAtTime(.0001, at + len);
  o.connect(g).connect(ctx.destination); o.start(at); o.stop(at + len);
}

export function keySound(pack, { ok = true, space = false } = {}) {
  const p = PACKS[pack]; if (!p || !ready()) return;
  const t = ctx.currentTime, v = .9 + Math.random() * .2;
  const src = ctx.createBufferSource(), bp = ctx.createBiquadFilter(), g = ctx.createGain();
  src.buffer = noise; bp.type = 'bandpass'; bp.frequency.value = p.f * v * (space ? .6 : 1); bp.Q.value = p.q;
  g.gain.setValueAtTime(p.gain * .5, t); g.gain.exponentialRampToValueAtTime(.0001, t + p.len);
  src.connect(bp).connect(g).connect(ctx.destination); src.start(t); src.stop(t + .1);
  tone(p.body * v * (space ? .75 : 1), t, .05, p.bodyGain * .4);
  if (!ok) tone(140, t, .09, .1, 'square');
}

export function chime(pack) {
  if (pack === 'off' || !ready()) return;
  [523, 659, 784].forEach((f, i) => tone(f, ctx.currentTime + i * .08, .35, .07, 'triangle'));
}
