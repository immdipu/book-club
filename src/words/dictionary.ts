// Word meanings from Wiktionary (free and open, no account). Only the single tapped word is sent.
import {
  type Form,
  harmlessFirst,
  hasTranslationPage,
  describeForm,
  isAboutBody,
  type Meaning,
  readSimpleEntry,
  readTranslations,
  simplerForms,
} from './wikitext.ts';

/** `base` is the word to learn and to translate: "last" when the book says "lasted". */
export type Entry = { word: string; base: string; meanings: Meaning[]; language: string };

export class DictionaryOffline extends Error {}

const answers = new Map<string, Promise<unknown>>();

/** Asks once for each address and remembers the answer while the app is open. */
function ask<Answer>(address: string): Promise<Answer | null> {
  let answer = answers.get(address);
  if (!answer) {
    answer = fetch(address, {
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
  const answer = await ask<{ parse?: { wikitext: string } }>(
    `https://${site}.wiktionary.org/w/api.php?${query}`,
  );
  return answer?.parse?.wikitext ?? null;
}

/**
 * Puts the meanings of the base word first: in a story, "saw" is the past of "see" far more often than a tool.
 * `readBase` gives the meanings of another word.
 */
async function joinMeanings(
  word: string,
  language: string,
  own: { meanings: Meaning[]; forms: Form[] },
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
      const sameKind = all.filter((one) => one.kind === kind);
      // "stones" is also a form of the verb "stone", which may have no meaning of its own.
      if (sameKind.length === 0 && groups.some((group) => group.base === base)) continue;
      const from = how === 'same' ? `same as ${base}` : `${how} of ${base}`;
      const meanings = (sameKind.length > 0 ? sameKind : all)
        .slice(0, 4)
        .map((one) => ({ ...one, from }));
      if (meanings.length > 0) groups.push({ base, meanings });
    }
  };
  await addGroups(own.forms.filter((form) => form.how !== 'same'));
  if (own.meanings.length > 0) groups.push({ base: word, meanings: own.meanings });
  // Another spelling only helps when the word has nothing to say itself.
  if (groups.length === 0) await addGroups(own.forms);
  if (groups.length === 0) return null;
  return {
    word,
    base: groups[0].base,
    meanings: groups.flatMap((group) => group.meanings),
    language,
  };
}

async function simpleMeaning(word: string): Promise<Entry | null> {
  const page = await wikitext('simple', word);
  if (!page) return null;
  return joinMeanings(word, 'en', readSimpleEntry(page), async (base) => {
    const basePage = await wikitext('simple', base);
    return basePage ? readSimpleEntry(basePage).meanings : [];
  });
}

type FullEntry = { partOfSpeech: string; language: string; definitions: { definition: string }[] };

async function readFullEntry(
  word: string,
  language: string,
): Promise<{ meanings: Meaning[]; forms: Form[] }> {
  const meanings: Meaning[] = [];
  const forms: Form[] = [];
  const answer = await ask<Record<string, FullEntry[]>>(
    `https://en.wiktionary.org/api/rest_v1/page/definition/${encodeURIComponent(word)}`,
  );
  const entries = answer?.[language];
  if (!Array.isArray(entries)) return { meanings, forms };
  for (const entry of entries) {
    for (const { definition } of entry.definitions) {
      const html = new DOMParser().parseFromString(definition, 'text/html');
      html.querySelectorAll('style, script, ol, ul').forEach((node) => node.remove());
      const text = (html.body.textContent ?? '').replace(/\s+/g, ' ').trim();
      const base = html.querySelector('.form-of-definition-link a')?.textContent;
      if (base) forms.push({ kind: entry.partOfSpeech, how: describeForm(text), base });
      else if (text) meanings.push({ kind: entry.partOfSpeech, text });
    }
  }
  return { meanings, forms };
}

async function fullMeaning(word: string, language: string): Promise<Entry | null> {
  const own = await readFullEntry(word, language);
  return joinMeanings(
    word,
    language,
    own,
    async (base) => (await readFullEntry(base, language)).meanings,
  );
}

export async function lookUp(text: string, language: string): Promise<Entry | null> {
  const entry = await findEntry(text, language);
  return entry && { ...entry, meanings: harmlessFirst(entry.meanings) };
}

async function findEntry(text: string, language: string): Promise<Entry | null> {
  const lower = text.toLowerCase();
  const spellings = lower === text ? [text] : [lower, text];
  if (language !== 'en') {
    for (const spelling of spellings) {
      const entry = await fullMeaning(spelling, language);
      if (entry) return entry;
    }
    if (language !== 'zh') return null;
    // Simplified Chinese words only point to the traditional spelling, where the meaning is.
    const traditional = (await wikitext('en', text))?.match(/\{\{zh-see\|([^|}]+)/)?.[1];
    return traditional ? fullMeaning(traditional, language) : null;
  }
  for (const spelling of spellings) {
    const entry = await simpleMeaning(spelling);
    if (!entry) continue;
    const usable = entry.meanings.filter((one) => !isAboutBody(one));
    if (entry.meanings.length > 1 && usable.length !== 1) return entry;
    // The simple dictionary often knows one meaning only. The full one adds the others.
    const full = await fullMeaning(entry.base, 'en').catch(() => null);
    const first = usable[0] ?? entry.meanings[0];
    const more =
      full?.meanings
        .filter((one) => one.kind === first.kind)
        .map((one) => ({ ...one, from: first.from })) ?? [];
    // The full one does not say what is rude, so this warning stays among the first two.
    const meanings = first.isRude
      ? [...more.slice(0, 1), first, ...more.slice(1)]
      : [first, ...more];
    return { ...entry, meanings };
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

async function translationsOf(word: string, kind: string, languageCode: string): Promise<string[]> {
  const page = await wikitext('en', word);
  if (!page) return [];
  if (hasTranslationPage(page)) {
    const own = await wikitext('en', `${word}/translations`);
    const found = own ? readTranslations(own, languageCode, kind) : [];
    if (found.length > 0) return found;
  }
  return readTranslations(page, languageCode, kind);
}

/** The word in the reader's own language. Wiktionary keeps translations for English words only. */
export async function translate(
  word: string,
  kind: string,
  languageCode: string,
): Promise<string[]> {
  const own = await translationsOf(word, kind, languageCode);
  if (own.length > 0) return own;
  // The simple dictionary explains "was" and "could" themselves, but their translations stand under "be" and "can".
  const { forms } = await readFullEntry(word, 'en');
  const form = forms.find((one) => one.kind === kind && one.how !== 'same');
  return form ? translationsOf(form.base, kind, languageCode) : [];
}
