import { asResponse, openStore } from './book/storage.ts';

const settingsAddress = './kept/settings';

// ---- Small choices: colours, text size, language ----

const settingNames = ['look', 'my-language', 'hints-seen', 'large-text-offered'];

export function readSetting(name: string): string | null {
  try {
    return localStorage.getItem(name);
  } catch {
    return null;
  }
}

let copyTimer: ReturnType<typeof setTimeout>;

export function saveSetting(name: string, value: string) {
  try {
    localStorage.setItem(name, value);
  } catch {
    // The choice still applies until the app closes.
    return;
  }
  clearTimeout(copyTimer);
  copyTimer = setTimeout(async () => {
    const all = settingNames
      .map((one) => [one, readSetting(one)])
      .filter(([, saved]) => saved !== null);
    const store = await openStore();
    await store.put(settingsAddress, asResponse(Object.fromEntries(all)));
  }, 400);
}

/** Brings the choices back after Safari has emptied localStorage. Returns true when there was something to restore. */
export async function restoreSettings(): Promise<boolean> {
  if (settingNames.some((name) => readSetting(name) !== null)) return false;
  const store = await openStore();
  const saved = await (await store.match(settingsAddress))?.json();
  if (!saved) return false;
  for (const name of settingNames)
    if (typeof saved[name] === 'string') saveSetting(name, saved[name]);
  return true;
}
