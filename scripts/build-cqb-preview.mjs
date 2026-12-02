import { copyFile, mkdir, rename } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import react from '@vitejs/plugin-react';
import { build } from 'vite';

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
