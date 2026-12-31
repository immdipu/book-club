import { cpSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import react from '@vitejs/plugin-react';
import { defineConfig, type Connect, type Plugin } from 'vite';

// pdf.js and the reading voice load parts of themselves by URL, so those files are copied into public/.
copyPdfJs();
copyPhonon();

function copyPdfJs() {
  const source = 'node_modules/pdfjs-dist';
  const workerCopy = 'public/pdfjs/pdf.worker.min.mjs';
  const polyfills = readFileSync('src/pdf/olderBrowsers.js', 'utf8');
  const readWorker = (file: string) =>
    polyfills + readFileSync(`${source}/legacy/build/${file}`, 'utf8');

  // pdf.js reverses Arabic text sign by sign, but one sign can stand for two letters.
  // Reversing the letters inside each sign first gives the right order in the end.
  const original = 'u||m.str.push(d);';
  const patched =
    'u||m.str.push(/[\\u0590-\\u08ff\\ufb1d-\\ufdff\\ufe70-\\ufefc]/.test(d)?[...d.normalize("NFKC")].reverse().join(""):d);';
  const worker = readWorker('pdf.worker.min.mjs').replace(original, () => patched);
  if (!worker.includes(patched)) {
    throw new Error(
      'pdf.js has changed, so its Arabic can no longer be repaired. See vite.config.ts.',
    );
  }

  if (existsSync(workerCopy) && readFileSync(workerCopy, 'utf8') === worker) return;
  for (const folder of ['cmaps', 'standard_fonts', 'wasm', 'iccs']) {
    cpSync(`${source}/${folder}`, `public/pdfjs/${folder}`, {
      recursive: true,
      filter: (path) => !path.includes('quickjs'),
    });
  }
  writeFileSync('public/pdfjs/pdf.renderer.min.mjs', readWorker('pdf.renderer.min.mjs'));
  // Written last. If something fails before this, the next start copies everything again.
  writeFileSync(workerCopy, worker);
}

function copyPhonon() {
  const source = 'node_modules/phonon-tts';
  const versionFile = 'public/phonon/version.txt';
  const { version } = JSON.parse(readFileSync(`${source}/package.json`, 'utf8'));
  if (existsSync(versionFile) && readFileSync(versionFile, 'utf8') === version) return;
  rmSync('public/phonon', { recursive: true, force: true });
  cpSync(source, 'public/phonon', {
    recursive: true,
    // The build with threads cannot run inside Free4Talk's iframe.
    filter: (path) => !/wasm-threads|\.d\.ts$|README|package\.json/.test(path),
  });
  writeFileSync(versionFile, version);
}

/** Serves a fake Free4Talk room for testing on this computer. It is not part of the built app. */
function testRoom(): Plugin {
  const files: Record<string, string> = {
    '/room': 'dev/room.html',
    '/external-app-client.html': 'dev/external-app-client.html',
  };
  const serve: Connect.NextHandleFunction = (request, response, next) => {
    const file = files[(request.url ?? '').split('?')[0]];
    if (!file) return next();
    response.setHeader('content-type', 'text/html; charset=utf-8');
    response.end(readFileSync(file));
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
    // The pdf.js workers are copied as they are and do not run in browsers older than these.
    target: ['chrome94', 'safari16.4', 'ios16.4', 'firefox98'],
    chunkSizeWarningLimit: 700,
    // Ships the licences of all packages with the app.
    license: { fileName: 'licenses.md' },
  },
  worker: { format: 'es' },
  // It looks for its .wasm file next to itself, so it has to stay where it is.
  optimizeDeps: { exclude: ['onnxruntime-web'] },
  server: { port: 5174, strictPort: true, host: true },
  preview: { port: 4174, strictPort: true, host: true },
});
