import { cpSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import react from '@vitejs/plugin-react';
import { defineConfig, type Connect, type Plugin } from 'vite';

// pdf.js loads its workers, fonts and character maps by address, so they are copied next to the app.
const pdfjs = 'node_modules/pdfjs-dist';
const copiedWorker = 'public/pdfjs/pdf.worker.min.mjs';
const forOlderBrowsers = readFileSync('src/book/olderBrowsers.js', 'utf8');
const readWorker = (file: string) =>
  forOlderBrowsers + readFileSync(`${pdfjs}/legacy/build/${file}`, 'utf8');

// pdf.js turns Arabic round sign by sign. One sign can stand for two letters, so its letters are turned round first.
const addsLetters = 'u||m.str.push(d);';
const addsArabicLetters =
  'u||m.str.push(/[\\u0590-\\u08ff\\ufb1d-\\ufdff\\ufe70-\\ufefc]/.test(d)?[...d.normalize("NFKC")].reverse().join(""):d);';
const worker = readWorker('pdf.worker.min.mjs').replace(addsLetters, () => addsArabicLetters);
if (!worker.includes(addsArabicLetters)) {
  throw new Error(
    'pdf.js has changed, so its Arabic can no longer be repaired. See vite.config.ts.',
  );
}

if (!existsSync(copiedWorker) || readFileSync(copiedWorker, 'utf8') !== worker) {
  for (const folder of ['cmaps', 'standard_fonts', 'wasm', 'iccs']) {
    cpSync(`${pdfjs}/${folder}`, `public/pdfjs/${folder}`, {
      recursive: true,
      filter: (path) => !path.includes('quickjs'),
    });
  }
  writeFileSync('public/pdfjs/pdf.renderer.min.mjs', readWorker('pdf.renderer.min.mjs'));
  // The worker comes last. If something fails before it, the next start copies everything again.
  writeFileSync(copiedWorker, worker);
}

// The voice that sounds human also loads its parts by address. The build for several threads never runs in Free4Talk's frame.
const phonon = 'node_modules/phonon-tts';
const phononVersion = JSON.parse(readFileSync(`${phonon}/package.json`, 'utf8')).version;
const copiedPhonon = 'public/phonon/version.txt';
if (!existsSync(copiedPhonon) || readFileSync(copiedPhonon, 'utf8') !== phononVersion) {
  rmSync('public/phonon', { recursive: true, force: true });
  cpSync(phonon, 'public/phonon', {
    recursive: true,
    filter: (path) => !/wasm-threads|\.d\.ts$|README|package\.json/.test(path),
  });
  writeFileSync(copiedPhonon, phononVersion);
}

/** The pretend Free4Talk room, for testing on this computer. It is never part of the published app. */
function testRoom(): Plugin {
  const serve: Connect.NextHandleFunction = (request, response, next) => {
    const path = (request.url ?? '').split('?')[0];
    const files: Record<string, string> = {
      '/room': 'dev/room.html',
      '/external-app-client.html': 'dev/external-app-client.html',
    };
    if (!files[path]) return next();
    response.setHeader('content-type', 'text/html; charset=utf-8');
    response.end(readFileSync(files[path]));
  };
  return {
    name: 'test-room',
    configureServer: (server) => void server.middlewares.use(serve),
    configurePreviewServer: (server) => void server.middlewares.use(serve),
  };
}

export default defineConfig({
  base: './',
  plugins: [react(), testRoom()],
  build: {
    outDir: 'book-club',
    emptyOutDir: true,
    // The pdf.js workers are copied as they are, and older browsers than these cannot read them.
    target: ['chrome94', 'safari16.4', 'ios16.4', 'firefox98'],
    chunkSizeWarningLimit: 700,
    // The licences of everything inside the built app travel with it.
    license: { fileName: 'licenses.md' },
  },
  server: { port: 5174, strictPort: true, host: true },
  preview: { port: 4174, strictPort: true, host: true },
});
