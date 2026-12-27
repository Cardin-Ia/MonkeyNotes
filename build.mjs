// Bundles src/ into index.html (the whole app) and monkey.js (the 3D scene, fetched after the page is ready).
import { createHash } from 'node:crypto';
import { build } from 'esbuild';
import { readFile, writeFile } from 'node:fs/promises';

const opts = { bundle: true, minify: true, write: false, target: 'es2022', legalComments: 'none' };
const [js, css, scene, html] = await Promise.all([
  build({ ...opts, entryPoints: ['src/main.js'], format: 'esm' }), build({ ...opts, entryPoints: ['src/style.css'] }),
  build({ ...opts, entryPoints: ['src/scene.js'], format: 'iife', globalName: 'monkeyStage' }), readFile('src/index.html', 'utf8'),
]);
const monkey = scene.outputFiles[0].text, version = createHash('sha256').update(monkey).digest('hex').slice(0, 8);
const out = html.replace('/*SCENE*/', `monkey.js?v=${version}`).replace('/*CSS*/', () => css.outputFiles[0].text.trim()).replace('/*JS*/', () => js.outputFiles[0].text.trim().replace(/<\/script/gi, '<\\/script'));
await Promise.all([writeFile('index.html', out), writeFile('monkey.js', monkey)]);
console.log(`index.html ${(out.length / 1024).toFixed(0)} KB, monkey.js ${(monkey.length / 1024).toFixed(0)} KB`);
