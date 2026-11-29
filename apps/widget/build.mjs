import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';

// One file, no runtime dependencies, so the page pays for one request. The file name carries a
// hash of its content, so a CDN can cache it for a year and a new build is a new name.
const apiUrl = process.env.WIDGET_API_URL ?? 'http://localhost:4000';
await mkdir('dist', { recursive: true });
const result = await build({
  entryPoints: ['src/main.ts'],
  bundle: true,
  minify: true,
  format: 'iife',
  target: ['es2020'],
  write: false,
  define: { __API_URL__: JSON.stringify(apiUrl) },
  legalComments: 'none',
});
const code = result.outputFiles[0].contents;
const hash = createHash('sha256').update(code).digest('hex').slice(0, 10);
await writeFile(`dist/widget.${hash}.js`, code);
await writeFile('dist/widget.js', code);
// The web app serves the script from its root, so the code shops paste works on the same address.
await mkdir('../web/public', { recursive: true });
await writeFile('../web/public/widget.js', code);
await writeFile(
  'dist/manifest.json',
  JSON.stringify({ file: `widget.${hash}.js`, bytes: code.length }),
);
console.log(`widget.${hash}.js ${code.length} bytes`);
