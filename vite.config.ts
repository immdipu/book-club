import { cpSync, existsSync, readFileSync } from 'node:fs';
import react from '@vitejs/plugin-react';
import { defineConfig, type Connect, type Plugin } from 'vite';

// pdf.js loads its workers, fonts and character maps by address, so they are copied next to the app.
const pdfjs = 'node_modules/pdfjs-dist';
if (!existsSync('public/pdfjs/pdf.worker.min.mjs')) {
  for (const file of ['pdf.worker.min.mjs', 'pdf.renderer.min.mjs']) {
    cpSync(`${pdfjs}/legacy/build/${file}`, `public/pdfjs/${file}`);
  }
  for (const folder of ['cmaps', 'standard_fonts', 'wasm', 'iccs']) {
    cpSync(`${pdfjs}/${folder}`, `public/pdfjs/${folder}`, {
      recursive: true,
      filter: (path) => !path.includes('quickjs'),
    });
  }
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
    outDir: 'same-page',
    emptyOutDir: true,
    target: ['es2020', 'chrome87', 'safari14.1', 'firefox91'],
    chunkSizeWarningLimit: 700,
    // The licences of everything inside the built app travel with it.
    license: { fileName: 'licenses.md' },
  },
  server: { port: 5174, strictPort: true, host: true },
  preview: { port: 4174, strictPort: true, host: true },
});
