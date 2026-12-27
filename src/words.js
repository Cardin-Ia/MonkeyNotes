const COMMON = 'the be of and a to in he have it that for they with as not on she at by this we you do but from or which one would all will there say who make when can more if no man out other so what time up go about than into could only new year some take come these know see use get like then first any work now may such give over think most even find day also after way many must look before great back through long where much should well people down own just because good each those feel seem how high too place little world very still hand old life tell write become here show house both between need mean call under last right move thing general school never same another begin while number part turn real leave might want point form off child few small since against ask late home interest large person end open follow during without again hold around possible head word problem however lead system set order eye plan run keep face fact group play stand increase early course change help line'.split(' ');
const EXTRA = 'theory memory energy quantity measure structure function process method analysis evidence example question answer chapter student lecture notebook diagram equation variable average history language culture economy market policy biology physics chemistry molecule reaction pressure velocity gravity frequency signal network computer software database algorithm sequence pattern experiment result sample observe compare describe explain define predict review summary balance oxygen carbon protein tissue muscle nerve climate ocean mountain river forest animal species village empire treaty justice citizen council budget exchange supply demand industry factory machine vehicle engine bridge concrete museum gallery portrait melody rhythm orchestra quickly exactly jungle zebra puzzle wizard oxide quartz journal query fixed boxes vivid equip'.split(' ');
const ALL = [...COMMON, ...EXTRA];

const QUOTES = [
  ['If I have seen further, it is by standing on the shoulders of giants.', 'Isaac Newton'],
  ['It is a truth universally acknowledged, that a single man in possession of a good fortune, must be in want of a wife.', 'Jane Austen, Pride and Prejudice'],
  ['There is grandeur in this view of life, with its several powers, having been originally breathed into a few forms or into one.', 'Charles Darwin, On the Origin of Species'],
  ['Call me Ishmael. Some years ago - never mind how long precisely - having little or no money in my purse, and nothing particular to interest me on shore, I thought I would sail about a little and see the watery part of the world.', 'Herman Melville, Moby-Dick'],
  ['The Analytical Engine weaves algebraical patterns just as the Jacquard loom weaves flowers and leaves.', 'Ada Lovelace'],
  ['It was the best of times, it was the worst of times, it was the age of wisdom, it was the age of foolishness, it was the epoch of belief, it was the epoch of incredulity.', 'Charles Dickens, A Tale of Two Cities'],
  ['Four score and seven years ago our fathers brought forth on this continent, a new nation, conceived in Liberty, and dedicated to the proposition that all men are created equal.', 'Abraham Lincoln, Gettysburg Address'],
  ['I went to the woods because I wished to live deliberately, to front only the essential facts of life, and see if I could not learn what it had to teach.', 'Henry David Thoreau, Walden'],
  ['You see, but you do not observe. The distinction is clear.', 'Arthur Conan Doyle, A Scandal in Bohemia'],
];
const pick = a => a[Math.random() * a.length | 0];

export function decorate(words, { punct, nums }) {
  let cap = punct;
  return words.map((w, i) => {
    if (nums && Math.random() < .12) w = String(Math.random() * 10 ** (1 + Math.random() * 3 | 0) | 0);
    if (!punct) return w;
    if (cap) { w = w[0].toUpperCase() + w.slice(1); cap = false; }
    const r = Math.random();
    if (i === words.length - 1 || r < .09) { cap = true; return w + pick(['.', '.', '.', '?', '!']); }
    if (r < .2) return w + pick([',', ',', ',', ';', ':']);
    if (r < .24) return `"${w}"`;
    if (r < .27) return `(${w})`;
    return w;
  });
}

export function randomWords(n, opts = {}, from) {
  const src = from?.length ? from : ALL, out = [];
  while (out.length < n) { const w = pick(src); if (src.length < 3 || w !== out.at(-1)) out.push(w); }
  return decorate(out, opts).join(' ');
}

/** Words rich in the letters somebody misses most. */
export function weakWords(n, keys, opts = {}) {
  const letters = keys.filter(k => /[a-z]/.test(k));
  if (!letters.length) return randomWords(n, opts);
  const scored = ALL.map(w => [w, letters.reduce((s, k, i) => s + (w.split(k).length - 1) * (letters.length - i), 0) / Math.sqrt(w.length)]).filter(x => x[1] > 0).sort((a, b) => b[1] - a[1]).slice(0, 45).map(x => x[0]);
  return randomWords(n, opts, scored);
}

let lastQuote;
export function quote() { let q; do q = pick(QUOTES); while (q === lastQuote); lastQuote = q; return { text: q[0], by: q[1] }; }

export const DEMO = { title: 'How CPU caches work', slides: [
  { time: '0:00', title: 'Why caches exist', notes: ['Main memory is hundreds of times slower than the processor.', 'A cache keeps recently used data close to the CPU, so most reads skip the long trip.'] },
  { time: '0:35', title: 'Locality', notes: ['Temporal locality means data used once is likely to be used again soon.', 'Spatial locality means nearby addresses are likely to be read next, so caches load whole lines.'] },
  { time: '1:20', title: 'Hits, misses, and AMAT', notes: ['A hit is found in the cache, and a miss must go to the next level.', 'Average access time equals hit time plus miss rate times miss penalty.'] },
  { time: '2:05', title: 'Replacement policies', notes: ['When a set is full, the cache must evict a line.', 'LRU removes the line unused for the longest time, while random is cheaper in hardware.'] },
  { time: '2:50', title: 'Write policies', notes: ['Write-through updates memory on every store, which is simple but slow.', 'Write-back waits until the line is evicted, and a dirty bit remembers which lines changed.'] },
] };
