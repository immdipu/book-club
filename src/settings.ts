import { asResponse, openStore } from './book/storage.ts';

const settingsAddress = './kept/settings';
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
    // The setting still applies until the app closes.
    return;
  }
  // Safari clears localStorage in iframes, so keep a copy in Cache Storage.
  clearTimeout(copyTimer);
  copyTimer = setTimeout(() => copySettings().catch(() => {}), 400);
}

async function copySettings() {
  const entries = settingNames
    .map((name) => [name, readSetting(name)])
    .filter(([, value]) => value !== null);
  const store = await openStore();
  await store.put(settingsAddress, asResponse(Object.fromEntries(entries)));
}

/** Restores the settings from the copy if localStorage was cleared. Returns true if there was a copy. */
export async function restoreSettings(): Promise<boolean> {
  if (settingNames.some((name) => readSetting(name) !== null)) return false;
  const store = await openStore();
  const saved = await (await store.match(settingsAddress))?.json();
  if (!saved) return false;
  for (const name of settingNames) {
    if (typeof saved[name] === 'string') saveSetting(name, saved[name]);
  }
  return true;
}

/**
 * A setting that is '1' while a voice starts and makes its first sentence. If it is still there on the next visit, the
 * browser crashed on that voice. Call this once, when the app starts.
 */
export function hasCrashedOn(testName: string): boolean {
  const hasCrashed = readSetting(testName) === '1';
  if (hasCrashed) saveSetting(testName, '');
  // Closing or leaving the app during the first sentence is not a crash. After a crash these events never come.
  for (const type of ['pagehide', 'visibilitychange']) {
    window.addEventListener(type, () => saveSetting(testName, ''));
  }
  return hasCrashed;
}
