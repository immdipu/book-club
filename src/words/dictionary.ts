// Word meanings from Wiktionary (free and open, no account). Only the single tapped word is sent.
import { hasTranslationPage, readSimpleEntry, readTranslations, simplerForms, type Meaning } from './wikitext.ts';

export type Entry = { word: string; meanings: Meaning[]; language: string };

export class DictionaryOffline extends Error {}

const answers = new Map<string, Promise<unknown>>();

/** Asks once for each address and remembers the answer while the app is open. */
function ask<Answer>(address: string): Promise<Answer | null> {
  let answer = answers.get(address);
  if (!answer) {
    answer = fetch(address, { signal: AbortSignal.timeout?.(9000), credentials: 'omit', referrerPolicy: 'no-referrer' })
      .catch(() => {
        throw new DictionaryOffline();
      })
      .then((response) => {
        if (response.status === 404) return null;
        if (!response.ok) throw new DictionaryOffline();
        return response.json();
      });
    answers.set(address, answer);
    answer.catch(() => answers.delete(address));
  }
  return answer as Promise<Answer | null>;
}

async function wikitext(site: 'simple' | 'en', word: string): Promise<string | null> {
  const query = new URLSearchParams({
    action: 'parse',
    page: word,
    prop: 'wikitext',
    redirects: '1',
    format: 'json',
    formatversion: '2',
    origin: '*',
  });
  const answer = await ask<{ parse?: { wikitext: string } }>(`https://${site}.wiktionary.org/w/api.php?${query}`);
  return answer?.parse?.wikitext ?? null;
}

async function simpleMeaning(word: string): Promise<Entry | null> {
  const page = await wikitext('simple', word);
  if (!page) return null;
  const { meanings, base } = readSimpleEntry(page);
  const saysOnlyForm = base && base !== word && meanings.every((one) => / of /.test(one.text));
  if (saysOnlyForm) {
    const basePage = await wikitext('simple', base);
    const found = basePage ? readSimpleEntry(basePage).meanings : [];
    if (found.length > 0) return { word: base, meanings: found, language: 'en' };
  }
  return meanings.length > 0 ? { word, meanings, language: 'en' } : null;
}

type FullEntry = { partOfSpeech: string; language: string; definitions: { definition: string }[] };

async function fullMeaning(word: string, language: string): Promise<Entry | null> {
  const answer = await ask<Record<string, FullEntry[]>>(
    `https://en.wiktionary.org/api/rest_v1/page/definition/${encodeURIComponent(word)}`,
  );
  const entries = answer?.[language];
  if (!Array.isArray(entries)) return null;
  const meanings: Meaning[] = [];
  let base: string | null = null;
  for (const entry of entries) {
    for (const { definition } of entry.definitions) {
      const html = new DOMParser().parseFromString(definition, 'text/html');
      html.querySelectorAll('style, script, ol, ul').forEach((node) => node.remove());
      const text = (html.body.textContent ?? '').replace(/\s+/g, ' ').trim();
      base ??= html.querySelector('.form-of-definition-link a')?.textContent ?? null;
      if (text) meanings.push({ kind: entry.partOfSpeech, text });
    }
  }
  if (base && base !== word && meanings.length > 0 && / of /.test(meanings[0].text)) {
    const found = await fullMeaning(base, language);
    if (found) return found;
  }
  return meanings.length > 0 ? { word, meanings, language } : null;
}

export async function lookUp(text: string, language: string): Promise<Entry | null> {
  const lower = text.toLowerCase();
  const spellings = lower === text ? [text] : [lower, text];
  if (language !== 'en') {
    for (const spelling of spellings) {
      const entry = await fullMeaning(spelling, language);
      if (entry) return entry;
    }
    return null;
  }
  for (const spelling of spellings) {
    const entry = await simpleMeaning(spelling);
    if (entry) return entry;
  }
  for (const spelling of spellings) {
    const entry = await fullMeaning(spelling, 'en');
    if (entry) return entry;
  }
  for (const form of simplerForms(lower)) {
    const entry = (await simpleMeaning(form)) ?? (await fullMeaning(form, 'en'));
    if (entry) return entry;
  }
  // "waistcoat-pocket" has no entry of its own, but "waistcoat" does.
  if (lower.includes('-')) {
    for (const part of lower.split('-').filter((one) => one.length > 2)) {
      const entry = await simpleMeaning(part);
      if (entry) return entry;
    }
  }
  return null;
}

/** The word in the reader's own language. Wiktionary keeps translations for English words only. */
export async function translate(word: string, languageCode: string): Promise<string[]> {
  const page = await wikitext('en', word);
  if (!page) return [];
  if (hasTranslationPage(page)) {
    const own = await wikitext('en', `${word}/translations`);
    const found = own ? readTranslations(own, languageCode) : [];
    if (found.length > 0) return found;
  }
  return readTranslations(page, languageCode);
}
