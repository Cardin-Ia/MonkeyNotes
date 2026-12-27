// One small line chart, drawn to its container's width, with a crosshair, tooltip and table.
import { el } from './dom.js';
const NS = 'http://www.w3.org/2000/svg';
const s = (tag, attrs, ...kids) => { const n = document.createElementNS(NS, tag); for (const k in attrs) n.setAttribute(k, attrs[k]); n.append(...kids); return n; };

const niceMax = v => { const p = 10 ** Math.floor(Math.log10(v)); return [1, 1.5, 2, 3, 4, 5, 6, 8, 10].map(m => m * p).find(m => m >= v); };

/** points: [{y, x (label), note}] ; ref: {y, label}; marks: indexes drawn as error ticks */
export function lineChart(points, { label, ref, xLabels, height = 190, unit = 'wpm' }) {
  const box = el('figure', { class: 'chart' }), tip = el('div', { class: 'tip', hidden: true });
  const svg = s('svg', { role: 'img', 'aria-label': `${label}. ${points.length} points, from ${points[0].y} to ${points.at(-1).y} ${unit}.`, tabindex: 0 });
  const table = el('details', {}, el('summary', {}, 'Show as a table'), el('div', { class: 'scroll' }, el('table', {}, el('thead', {}, el('tr', {}, el('th', {}, xLabels || 'Point'), el('th', {}, unit), el('th', {}, 'Detail'))), el('tbody', {}, ...points.map(p => el('tr', {}, el('td', {}, p.x), el('td', {}, String(p.y)), el('td', {}, p.note || '')))))));
  box.append(el('figcaption', {}, label), svg, tip, table);
  let W = 0, X, Y, cross, dot, at = -1;
  const show = i => {
    at = i; if (i < 0) { tip.hidden = true; cross.setAttribute('opacity', 0); dot.setAttribute('opacity', 0); return; }
    const p = points[i], x = X(i), y = Y(p.y);
    cross.setAttribute('x1', x); cross.setAttribute('x2', x); cross.setAttribute('opacity', 1);
    dot.setAttribute('cx', x); dot.setAttribute('cy', y); dot.setAttribute('opacity', 1);
    tip.hidden = false; tip.replaceChildren(el('b', {}, `${p.y} ${unit}`), el('span', {}, [p.x, p.note].filter(Boolean).join(', ')));
    tip.style.left = Math.min(W - tip.offsetWidth - 4, Math.max(4, x - tip.offsetWidth / 2)) + 'px'; tip.style.top = svg.offsetTop + Math.max(0, y - tip.offsetHeight - 12) + 'px';
  };
  const draw = () => {
    W = svg.clientWidth; if (!W) return;
    const H = height, L = 38, R = 14, T = 14, B = 24, max = niceMax(Math.max(10, ref?.y || 0, ...points.map(p => p.y)) * 1.05);
    X = i => L + (W - L - R) * (points.length === 1 ? .5 : i / (points.length - 1)); Y = v => T + (H - T - B) * (1 - v / max);
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`); svg.replaceChildren();
    for (const f of [0, .5, 1]) svg.append(s('line', { x1: L, x2: W - R, y1: Y(max * f), y2: Y(max * f), class: 'grid' }), s('text', { x: L - 8, y: Y(max * f) + 4, 'text-anchor': 'end' }, String(Math.round(max * f))));
    svg.append(s('text', { x: L, y: H - 5 }, points[0].x), s('text', { x: W - R, y: H - 5, 'text-anchor': 'end' }, points.length > 1 ? points.at(-1).x : ''));
    if (ref) svg.append(s('line', { x1: L, x2: W - R, y1: Y(ref.y), y2: Y(ref.y), class: 'ref' }));
    const d = points.map((p, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)} ${Y(p.y).toFixed(1)}`).join('');
    svg.append(s('path', { d: `${d}L${X(points.length - 1)} ${Y(0)}L${X(0)} ${Y(0)}Z`, class: 'area' }), s('path', { d, class: 'line', pathLength: 1 }));
    points.forEach((p, i) => { if (p.errors) svg.append(s('path', { d: `M${X(i) - 4} ${Y(0) - 12}l8 8m0 -8l-8 8`, class: 'miss' })); });
    svg.append(s('circle', { cx: X(points.length - 1), cy: Y(points.at(-1).y), r: 4.5, class: 'end' }));
    if (ref) svg.append(s('text', { x: L + 6, y: Y(ref.y) - 6 }, `${ref.label} ${ref.y}`));
    cross = s('line', { y1: T, y2: H - B, class: 'cross', opacity: 0 }); dot = s('circle', { r: 5, class: 'end', opacity: 0 }); svg.append(cross, dot);
    if (at >= 0) show(at);
  };
  const near = e => { const r = svg.getBoundingClientRect(), f = (e.clientX - r.left - 38) / (W - 52); show(Math.max(0, Math.min(points.length - 1, Math.round(f * (points.length - 1))))); };
  svg.addEventListener('pointermove', near); svg.addEventListener('pointerdown', near); svg.addEventListener('pointerleave', () => show(-1)); svg.addEventListener('blur', () => show(-1));
  svg.addEventListener('keydown', e => { const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (d) { e.preventDefault(); show(Math.max(0, Math.min(points.length - 1, (at < 0 ? points.length - 1 : at) + d))); } });
  svg.style.height = height + 'px';
  const ro = new ResizeObserver(draw); ro.observe(svg);
  return box;
}
