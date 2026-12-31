import { resolveConfig } from 'vite';

/** vite.config.ts copies files into public/ the first time. Test files that start together must not all do that. */
export async function globalSetup() {
  await resolveConfig({}, 'serve');
}
