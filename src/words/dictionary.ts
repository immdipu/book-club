// Looks up words in Wiktionary, which is free and needs no account. Only the tapped word is sent.
import {
  describeForm,
  type Form,
  hasTranslationPage,
  isAboutBody,
  type Meaning,
  type ParsedEntry,
  readSimpleEntry,
  readTranslations,
  simplerForms,
  sortOutRudeMeanings,
} from './wikitext.ts';

/** `base` is the word to learn and to translate: "last" when the book says "lasted". */
export type Entry = { word: string; base: string; meanings: Meaning[]; language: string };

export class DictionaryOffline extends Error {}

/** Answers are kept while the app is open, so nothing is asked twice. Failed requests are not kept. */
const requests = new Map<string, Promise<unknown>>();

function fetchJson<Result>(url: string): Promise<Result | null> {
  let request = requests.get(url);
  if (!request) {
    request = fetch(url, {
      signal: AbortSignal.timeout?.(9000),
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
    })
      .catch(() => {
        throw new DictionaryOffline();
      })
      .then((response) => {
        if (response.status === 404) return null;
        if (!response.ok) throw new DictionaryOffline();
        return response.json();
      });
    requests.set(url, request);
    request.catch(() => requests.delete(url));
  }
  return request as Promise<Result | null>;
}

async function fetchWikitext(site: 'simple' | 'en', word: string): Promise<string | null> {
  const query = new URLSearchParams({
    action: 'parse',
    page: word,
    prop: 'wikitext',
    redirects: '1',
    format: 'json',
    formatversion: '2',
    origin: '*',
  });
  const answer = await fetchJson<{ parse?: { wikitext: string } }>(
    `https://${site}.wiktionary.org/w/api.php?${query}`,
  );
  return answer?.parse?.wikitext ?? null;
}

/**
 * Adds the meanings of the base words and puts them first: in a story, "saw" is the past of "see" far more often than
 * a tool. `readBase` gives the meanings of another word.
 */
async function joinMeanings(
  word: string,
  language: string,
  own: ParsedEntry,
  readBase: (base: string) => Promise<Meaning[]>,
): Promise<Entry | null> {
  const groups: { base: string; meanings: Meaning[] }[] = [];
  const addGroups = async (forms: Form[]) => {
    for (const { kind, how, base } of forms) {
      const isKnown = groups.some(
        (group) => group.base === base && group.meanings[0]?.kind === kind,
      );
      if (base === word || isKnown || groups.length === 3) continue;
      const all = await readBase(base);
      const sameKind = all.filter((meaning) => meaning.kind === kind);
      // "stones" is also a form of the verb "stone", which may have no meaning of its own.
      if (sameKind.length === 0 && groups.some((group) => group.base === base)) continue;
      const from = how === 'same' ? `same as ${base}` : `${how} of ${base}`;
      const meanings = (sameKind.length > 0 ? sameKind : all)
        .slice(0, 4)
        .map((meaning) => ({ ...meaning, from }));
      if (meanings.length > 0) groups.push({ base, meanings });
    }
  };
  await addGroups(own.forms.filter((form) => form.how !== 'same'));
  if (own.meanings.length > 0) groups.push({ base: word, meanings: own.meanings });
  // Another spelling only helps when the word has no meaning of its own.
  if (groups.length === 0) await addGroups(own.forms);
  if (groups.length === 0) return null;
  return {
    word,
    base: groups[0].base,
    meanings: groups.flatMap((group) => group.meanings),
    language,
  };
}

/** From Simple English Wiktionary. */
async function simpleMeaning(word: string): Promise<Entry | null> {
  const page = await fetchWikitext('simple', word);
  if (!page) return null;
  return joinMeanings(word, 'en', readSimpleEntry(page), async (base) => {
    const basePage = await fetchWikitext('simple', base);
    return basePage ? readSimpleEntry(basePage).meanings : [];
  });
}

type FullEntry = { partOfSpeech: string; language: string; definitions: { definition: string }[] };

async function readFullEntry(word: string, language: string): Promise<ParsedEntry> {
  const meanings: Meaning[] = [];
  const forms: Form[] = [];
  const answer = await fetchJson<Record<string, FullEntry[]>>(
    `https://en.wiktionary.org/api/rest_v1/page/definition/${encodeURIComponent(word)}`,
  );
  const entries = answer?.[language];
  if (!Array.isArray(entries)) return { meanings, forms };
  for (const { partOfSpeech, definitions } of entries) {
    for (const { definition } of definitions) {
      const html = new DOMParser().parseFromString(definition, 'text/html');
      html.querySelectorAll('style, script, ol, ul').forEach((node) => node.remove());
      const text = (html.body.textContent ?? '').replace(/\s+/g, ' ').trim();
      const base = html.querySelector('.form-of-definition-link a')?.textContent;
      if (base) forms.push({ kind: partOfSpeech, how: describeForm(text), base });
      else if (text) meanings.push({ kind: partOfSpeech, text });
    }
  }
  return { meanings, forms };
}

/** From the English Wiktionary, which explains words of all languages in English. */
async function fullMeaning(word: string, language: string): Promise<Entry | null> {
  const own = await readFullEntry(word, language);
  return joinMeanings(word, language, own, async (base) => {
    const baseEntry = await readFullEntry(base, language);
    return baseEntry.meanings;
  });
}

export async function lookUp(text: string, language: string): Promise<Entry | null> {
  const entry =
    language === 'en' ? await findEnglishEntry(text) : await findForeignEntry(text, language);
  return entry && { ...entry, meanings: sortOutRudeMeanings(entry.meanings) };
}

/** Lower case first, because the word may only be capitalized as the first of a sentence. */
const spellingsOf = (text: string) => [...new Set([text.toLowerCase(), text])];

async function findForeignEntry(text: string, language: string): Promise<Entry | null> {
  for (const spelling of spellingsOf(text)) {
    const entry = await fullMeaning(spelling, language);
    if (entry) return entry;
  }
  if (language !== 'zh') return null;
  // Simplified Chinese words only point to the traditional spelling, where the meaning is.
  const page = await fetchWikitext('en', text);
  const traditional = page?.match(/\{\{zh-see\|([^|}]+)/)?.[1];
  return traditional ? fullMeaning(traditional, language) : null;
}

async function findEnglishEntry(text: string): Promise<Entry | null> {
  const spellings = spellingsOf(text);
  for (const spelling of spellings) {
    const entry = await simpleMeaning(spelling);
    if (entry) return addFullMeanings(entry);
  }
  for (const spelling of spellings) {
    const entry = await fullMeaning(spelling, 'en');
    if (entry) return entry;
  }
  const lower = text.toLowerCase();
  for (const form of simplerForms(lower)) {
    const entry = (await simpleMeaning(form)) ?? (await fullMeaning(form, 'en'));
    if (entry) return entry;
  }
  // "waistcoat-pocket" has no entry of its own, but "waistcoat" does.
  if (lower.includes('-')) {
    for (const part of lower.split('-').filter((item) => item.length > 2)) {
      const entry = await simpleMeaning(part);
      if (entry) return entry;
    }
  }
  return null;
}

/** The simple dictionary often knows only one meaning of a word. The full one adds the others. */
async function addFullMeanings(entry: Entry): Promise<Entry> {
  const usable = entry.meanings.filter((meaning) => !isAboutBody(meaning));
  if (entry.meanings.length > 1 && usable.length !== 1) return entry;
  const full = await fullMeaning(entry.base, 'en').catch(() => null);
  const first = usable[0] ?? entry.meanings[0];
  const more = (full?.meanings ?? [])
    .filter((meaning) => meaning.kind === first.kind)
    .map((meaning) => ({ ...meaning, from: first.from }));
  // The full dictionary does not say what is rude, so a rude first meaning stays among the two that are shown.
  const meanings = first.isRude ? [...more.slice(0, 1), first, ...more.slice(1)] : [first, ...more];
  return { ...entry, meanings };
}

async function translationsOf(word: string, kind: string, languageCode: string): Promise<string[]> {
  const page = await fetchWikitext('en', word);
  if (!page) return [];
  if (hasTranslationPage(page)) {
    const subpage = await fetchWikitext('en', `${word}/translations`);
    const found = subpage ? readTranslations(subpage, languageCode, kind) : [];
    if (found.length > 0) return found;
  }
  return readTranslations(page, languageCode, kind);
}

/** Works for English words only, because Wiktionary has no translations for others. */
export async function translate(
  word: string,
  kind: string,
  languageCode: string,
): Promise<string[]> {
  const own = await translationsOf(word, kind, languageCode);
  if (own.length > 0) return own;
  // The simple dictionary explains "was" and "could" themselves, but their translations stand under "be" and "can".
  const { forms } = await readFullEntry(word, 'en');
  const form = forms.find((item) => item.kind === kind && item.how !== 'same');
  return form ? translationsOf(form.base, kind, languageCode) : [];
}
