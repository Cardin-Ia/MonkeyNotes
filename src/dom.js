export const $ = (s, root = document) => root.querySelector(s);

/** el('button', {class:'x', onclick}, 'text', child) - text is always text, never markup */
export function el(tag, attrs = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (v === true) n.setAttribute(k, '');
    else n.setAttribute(k, v);
  }
  n.append(...kids.filter(k => k != null && k !== false));
  return n;
}

let toastTimer;
/** A short message, with an optional action such as Undo. */
export function toast(text, action, run) {
  const t = $('#toast'); clearTimeout(toastTimer);
  t.replaceChildren(el('span', {}, text), ...(action ? [el('button', { onclick: () => { t.hidden = true; run(); } }, action)] : []));
  t.hidden = false; toastTimer = setTimeout(() => { t.hidden = true; }, action ? 7000 : 3500);
}

export async function copy(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* fall through */ }
  const a = el('textarea', { style: 'position:fixed;opacity:0' }); a.value = text; document.body.append(a); a.select();
  let ok = false; try { ok = document.execCommand('copy'); } catch { /* unsupported */ } a.remove(); return ok;
}

const slugName = s => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 60) || 'notes';
export async function saveFile(title, data) {
  const filename = slugName(title) + '.md';
  if (window.claude?.use) {
    const d = await window.claude.use('downloads').catch(() => null);
    if (d) { try { await d.save({ filename, data }); return true; } catch { return false; } }
    return false;
  }
  const url = URL.createObjectURL(new Blob([data], { type: 'text/markdown' }));
  el('a', { href: url, download: filename }).click(); setTimeout(() => URL.revokeObjectURL(url), 5000);
  return true;
}
