import { copyFile, cp, mkdir, rename } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import react from '@vitejs/plugin-react';
import { build } from 'vite';
import { CQB_ART_DIRECTORY } from '../src/cqb/art/catalog.js';

const root = join(import.meta.dirname, '..');
const output = join(root, 'dist-cqb-preview');
const preview = join(output, 'cqb');
const logo = join('assets', 'icons', 'logo.svg');

await build({
  configFile: false,
  root,
  base: '/cqb/',
  plugins: [react()],
  build: {
    outDir: output,
    copyPublicDir: false,
    rolldownOptions: { input: join(root, 'cqb', 'index.html') }
  }
});

await rename(join(output, 'assets'), join(preview, 'assets'));
await mkdir(join(preview, dirname(logo)), { recursive: true });
await copyFile(join(root, 'public', logo), join(preview, logo));
await cp(join(root, 'public', CQB_ART_DIRECTORY), join(preview, CQB_ART_DIRECTORY), { recursive: true });
