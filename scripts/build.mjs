// Builds the unpacked extension into dist/ (load it from chrome://extensions).
import { context, build } from 'esbuild';
import { cpSync, mkdirSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const watch = process.argv.includes('--watch');
rmSync('dist', { recursive: true, force: true });
mkdirSync('dist', { recursive: true });
cpSync('static', 'dist', { recursive: true });
// Inter is bundled (not loaded from Google Fonts) so the extension makes no third-party requests.
const inter = 'node_modules/@fontsource-variable/inter';
mkdirSync('dist/fonts', { recursive: true });
cpSync(`${inter}/files/inter-latin-wght-normal.woff2`, 'dist/fonts/inter.woff2');
cpSync(`${inter}/LICENSE`, 'dist/fonts/LICENSE-Inter.txt');
execFileSync(process.execPath, ['scripts/icons.mjs', 'dist/icons'], { stdio: 'inherit' });

const options = {
  entryPoints: { background: 'src/background.ts', content: 'src/content.ts', options: 'src/options.ts' },
  outdir: 'dist',
  bundle: true,
  format: 'iife',
  target: 'chrome110',
  minify: !watch,
  sourcemap: watch ? 'inline' : false,
  logLevel: 'info',
};

if (watch) {
  const ctx = await context(options);
  await ctx.watch();
  console.log('Watching… reload the extension in chrome://extensions after changes.');
} else {
  await build(options);
  console.log('Built dist/ — load it via chrome://extensions → Developer mode → Load unpacked.');
}
