// Text helpers shared by the parser, the typing engine and the views.

const SYMBOLS = {
  '‘': "'", '’': "'", '‚': "'", '“': '"', '”': '"', '„': '"', '«': '"', '»': '"',
  '–': '-', '—': '-', '−': '-', '‐': '-', '‑': '-', '…': '...', '•': '-', '·': '-',
  '×': 'x', '÷': '/', '≤': '<=', '≥': '>=', '≠': '!=', '≈': '~', '→': '->', '←': '<-',
  '⇒': '=>', '⇔': '<=>', '±': '+/-', '∞': 'infinity', '√': 'sqrt ', '∑': 'sum ', '∫': 'integral ',
  '∂': 'd', '∈': 'in', '°': ' degrees', '²': '^2', '³': '^3', '½': '1/2', '¼': '1/4', '¾': '3/4',
  '©': '(c)', '®': '(r)', '™': '(tm)', 'ﬁ': 'fi', 'ﬂ': 'fl', '€': 'EUR ', '£': 'GBP ',
};
const GREEK = {
  α: 'alpha', β: 'beta', γ: 'gamma', δ: 'delta', ε: 'epsilon', ζ: 'zeta', η: 'eta', θ: 'theta',
  ι: 'iota', κ: 'kappa', λ: 'lambda', μ: 'mu', ν: 'nu', ξ: 'xi', π: 'pi', ρ: 'rho', σ: 'sigma',
  τ: 'tau', υ: 'upsilon', φ: 'phi', χ: 'chi', ψ: 'psi', ω: 'omega', Δ: 'Delta', Σ: 'Sigma',
  Ω: 'Omega', Θ: 'Theta', Λ: 'Lambda', Π: 'Pi', Φ: 'Phi', Ψ: 'Psi', Γ: 'Gamma', 'µ': 'mu',
};
const SYMBOL_RE = new RegExp('[' + Object.keys(SYMBOLS).join('') + ']', 'g');
const GREEK_RE = new RegExp('[' + Object.keys(GREEK).join('') + ']', 'g');

/** Make text typeable on an ordinary keyboard without losing meaning (letters of any script stay). */
export function clean(value) {
  let s = String(value ?? '').normalize('NFC').replace(SYMBOL_RE, c => SYMBOLS[c]);
  // A stray Greek letter is maths; a run of them is somebody writing Greek.
  if (!/\p{Script=Greek}{3}/u.test(s)) s = s.replace(GREEK_RE, c => GREEK[c]);
  return s.replace(/[^\x20-\x7e\p{L}\p{M}\p{N}]/gu, ' ').replace(/\s+/g, ' ').trim();
}

/** Strip accents, so "e" is accepted for "é". */
export const fold = s => s.normalize('NFD').replace(/\p{M}/gu, '');

export function sameChar(a, b, ignoreCase = false) {
  if (a === b) return true;
  if (a == null || b == null) return false;
  const x = fold(a), y = fold(b);
  return x === y || (ignoreCase && x.toLowerCase() === y.toLowerCase());
}

/** "1:02:03" or "04:30" to seconds; null when it is not a clock time. */
export function parseClock(t) {
  const m = /^(?:(\d+):)?(\d{1,3}):(\d{2})(?:[.,]\d+)?$/.exec((t || '').trim());
  return m ? (+m[1] || 0) * 3600 + +m[2] * 60 + +m[3] : null;
}

export function formatClock(sec) {
  sec = Math.max(0, Math.floor(sec));
  const h = Math.floor(sec / 3600), m = Math.floor(sec / 60) % 60, s = String(sec % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

export const countWords = s => (s.match(/\S+/g) || []).length;
export const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;
