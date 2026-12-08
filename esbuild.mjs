import * as esbuild from 'esbuild';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const distDir = path.join(root, 'dist');
fs.mkdirSync(distDir, { recursive: true });

// Remove legacy bundled WASM artifact if left over from an older build
const staleWasm = path.join(distDir, 'onig.wasm');
if (fs.existsSync(staleWasm)) {
  fs.unlinkSync(staleWasm);
}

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
  treeShaking: true,
  legalComments: 'none',
});

console.log('Built dist/extension.js (zero-WASM)');
