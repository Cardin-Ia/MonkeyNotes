// Bundles src/ into one self-contained index.html, so it can be hosted anywhere or opened from disk.
import { build } from 'esbuild';
import { readFile, writeFile } from 'node:fs/promises';

const opts = { bundle: true, minify: true, write: false, target: 'es2022', legalComments: 'none' };
const [js, css, html] = await Promise.all([
  build({ ...opts, entryPoints: ['src/main.js'], format: 'esm' }), build({ ...opts, entryPoints: ['src/style.css'] }), readFile('src/index.html', 'utf8'),
]);
const out = html.replace('/*CSS*/', () => css.outputFiles[0].text.trim()).replace('/*JS*/', () => js.outputFiles[0].text.trim().replace(/<\/script/gi, '<\\/script'));
await writeFile('index.html', out);
console.log(`index.html ${(out.length / 1024).toFixed(0)} KB`);
