import * as esbuild from 'esbuild';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const distDir = path.join(root, 'dist');
fs.mkdirSync(distDir, { recursive: true });

await esbuild.build({
  entryPoints: [path.join(root, 'src', 'extension.ts')],
  bundle: true,
  outfile: path.join(distDir, 'extension.js'),
  external: ['vscode'],
  format: 'cjs',
  platform: 'node',
  target: 'node18',
  sourcemap: false,
  minify: true,
});

const onigWasmSrc = path.join(root, 'node_modules', 'vscode-oniguruma', 'release', 'onig.wasm');
const onigWasmDst = path.join(distDir, 'onig.wasm');
fs.copyFileSync(onigWasmSrc, onigWasmDst);
console.log('Built dist/extension.js and copied dist/onig.wasm');
