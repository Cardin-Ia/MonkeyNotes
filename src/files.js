// Reads PDF, PowerPoint and text files in the browser. The two readers load only when needed.
const CDN = 'https://cdnjs.cloudflare.com/ajax/libs/';
const PDFJS = CDN + 'pdf.js/3.11.174/', loading = {};

function script(src, what) {
  return loading[src] ??= new Promise((ok, no) => {
    const s = document.createElement('script'); s.src = src; s.crossOrigin = 'anonymous'; s.onload = ok;
    s.onerror = () => { delete loading[src]; s.remove(); no(Error(`The ${what} reader could not load. Check your connection and try again.`)); };
    document.head.append(s);
  });
}

async function pdf(file, progress) {
  await script(PDFJS + 'pdf.min.js', 'PDF');
  const lib = window.pdfjsLib;
  lib.GlobalWorkerOptions.workerSrc = PDFJS + 'pdf.worker.min.js';
  let doc;
  // isEvalSupported off: a crafted font in this pdf.js line could otherwise run code
  try { doc = await lib.getDocument({ data: await file.arrayBuffer(), isEvalSupported: false }).promise; }
  catch (e) { throw Error(e?.name === 'PasswordException' ? `${file.name} is password protected. Save an unlocked copy and try again.` : `${file.name} could not be read as a PDF.`); }
  const out = [];
  for (let i = 1; i <= doc.numPages; i++) {
    progress(`Reading ${file.name}: page ${i} of ${doc.numPages}`);
    const { items } = await (await doc.getPage(i)).getTextContent();
    // keep the page's own lines, so a title does not run into the first bullet
    const text = items.map(x => (x.str || '') + (x.hasEOL ? '\n' : ' ')).join('').replace(/[ \t]+/g, ' ').replace(/ ?\n[ \n]*/g, '\n').trim();
    if (text) out.push(`[Slide ${i}]\n${text}`);
  }
  doc.destroy();
  return out.join('\n\n');
}

async function pptx(file, progress) {
  await script(CDN + 'jszip/3.10.1/jszip.min.js', 'PowerPoint');
  const bad = Error(`${file.name} does not look like a PowerPoint (.pptx) file.`);
  const zip = await window.JSZip.loadAsync(await file.arrayBuffer()).catch(() => { throw bad; });
  const xml = async p => zip.file(p) ? new DOMParser().parseFromString(await zip.file(p).async('string'), 'application/xml') : null;
  const paras = d => d ? [...d.getElementsByTagName('a:p')].map(p => [...p.getElementsByTagName('a:t')].map(t => t.textContent).join('').replace(/\s+/g, ' ').trim()).filter(Boolean) : [];
  const rels = d => d ? [...d.getElementsByTagName('Relationship')] : [];
  const deck = await xml('ppt/presentation.xml'); if (!deck) throw bad;
  const target = {}; rels(await xml('ppt/_rels/presentation.xml.rels')).forEach(r => { target[r.getAttribute('Id')] = r.getAttribute('Target'); });
  const ids = [...deck.getElementsByTagName('p:sldId')].map(e => e.getAttribute('r:id')), out = [];
  for (let i = 0; i < ids.length; i++) {
    progress(`Reading ${file.name}: slide ${i + 1} of ${ids.length}`);
    const path = target[ids[i]]?.replace(/^\/?(ppt\/)?/, ''); if (!path) continue;
    const body = paras(await xml('ppt/' + path));
    const note = rels(await xml(`ppt/slides/_rels/${path.split('/').pop()}.rels`)).find(r => /notesSlide/.test(r.getAttribute('Target')));
    const spoken = note ? paras(await xml('ppt/notesSlides/' + note.getAttribute('Target').split('/').pop())).filter(t => !/^\d+$/.test(t)) : [];
    if (body.length || spoken.length) out.push(`[Slide ${i + 1}]\n${[...body, ...spoken].join('\n')}`);
  }
  return out.join('\n\n');
}

export const ACCEPT = '.pdf,.pptx,.txt,.md,.srt,.vtt,text/plain,application/pdf,application/vnd.openxmlformats-officedocument.presentationml.presentation';

export async function readFile(file, progress = () => {}) {
  const n = file.name.toLowerCase();
  if (/\.(ppt|key|docx?)$/.test(n)) throw Error(`${file.name} is a type this page cannot read. Export it as PDF or .pptx and try again.`);
  if (/^(audio|video|image)\//.test(file.type)) throw Error(`${file.name} has no text in it. Use the Live tab to caption speech, or paste a transcript.`);
  progress(`Reading ${file.name}`);
  const text = n.endsWith('.pdf') ? await pdf(file, progress) : n.endsWith('.pptx') ? await pptx(file, progress) : await file.text();
  if (/\0/.test(text.slice(0, 2000))) throw Error(`${file.name} is not a text file.`);
  if (!text.trim()) throw Error(`${file.name} has no selectable text. Scanned pages need text recognition first.`);
  return /\.(srt|vtt)$/.test(n) ? text : `=== ${file.name} ===\n\n${text}`;
}
