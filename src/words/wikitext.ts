// Reads the parts we need out of Wiktionary pages. Pure text in, plain values out.

export type Meaning = { kind: string; text: string };

const kinds = ['Noun', 'Verb', 'Adjective', 'Adverb', 'Pronoun', 'Preposition', 'Conjunction', 'Interjection', 'Determiner', 'Proper noun', 'Phrase', 'Contraction', 'Expression', 'Auxiliary verb', 'Number', 'Article'];

/** Turns wiki markup into plain words. */
export function plainText(markup: string): string {
  let text = markup.replace(/<ref[^>]*>[\s\S]*?<\/ref>|<ref[^>]*\/>|<!--[\s\S]*?-->/g, '');
  // Templates can sit inside each other, so the innermost ones go first.
  for (let depth = 0; depth < 4 && text.includes('{{'); depth += 1) {
    text = text.replace(/\{\{([^{}]*)\}\}/g, (_, inside: string) => keepFromTemplate(inside));
  }
  return text
    .replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, '$1')
    .replace(/'{2,}/g, '')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+([.,;:!?])/g, '$1')
    .replace(/\s+/g, ' ')
    .replace(/^[\s.,;:]+/, '')
    .trim();
}

function keepFromTemplate(inside: string): string {
  const [name, ...rest] = inside.split('|');
  const values = rest.filter((value) => !value.includes('='));
  const form = name.trim().toLowerCase();
  if (/^(l|link|m|mention|w|term)$/.test(form)) return values.at(-1) ?? '';
  return '';
}

const formOf = /\{\{\s*(?:[a-z -]*\b(?:of|form|past|plural|participle|tense)[a-z -]*)\|(?:lang=\w+\||en\|)?([^|}=]+)/i;

/** When an entry only says "plural of rabbit", gives back "rabbit". */
export function baseWord(line: string): string | null {
  const template = line.match(formOf);
  if (template) return plainText(template[1]).toLowerCase() || null;
  const sentence = line.match(
    /\b(?:plural(?: form)?|past tense(?: and past participle)?|past participle|present participle|third[- ]person singular[^.]*?|comparative(?: form)?|superlative(?: form)?|form)\s+of\s+(?:the (?:verb|noun|word)\s+)?(?:'{2,}|\[\[|")+([^'\]"|]+)/i,
  );
  return sentence ? sentence[1].trim().toLowerCase() : null;
}

/** Meanings from Simple English Wiktionary, which is written for people learning English. */
export function readSimpleEntry(wikitext: string): { meanings: Meaning[]; base: string | null } {
  const meanings: Meaning[] = [];
  let base: string | null = null;
  let kind = '';
  for (const line of wikitext.split('\n')) {
    const heading = line.match(/^=+\s*([^=]+?)\s*=+\s*$/);
    if (heading) {
      kind = kinds.find((one) => one.toLowerCase() === heading[1].toLowerCase()) ?? '';
      continue;
    }
    base ??= line.startsWith('{{') || line.startsWith('#') ? baseWord(line) : null;
    if (!kind || !/^#\s*[^:*#\s]/.test(line)) continue;
    const text = plainText(line.slice(1));
    if (text.length > 2) meanings.push({ kind, text });
  }
  return { meanings, base };
}

/** Translations from the English Wiktionary, where they look like "* Spanish: {{t+|es|curioso}}". */
export function readTranslations(wikitext: string, languageCode: string, most = 4): string[] {
  const found: string[] = [];
  const pattern = new RegExp(`\\{\\{t{1,2}\\+?(?:-check)?\\|${languageCode}\\|([^|}]+)`, 'g');
  for (const match of wikitext.matchAll(pattern)) {
    const text = plainText(match[1]);
    if (text && !found.includes(text)) found.push(text);
    if (found.length >= most) break;
  }
  return found;
}

/** True when the page keeps its translations on a page of their own, as very common words do. */
export const hasTranslationPage = (wikitext: string) => /\{\{see translation subpage/i.test(wikitext);

/** Other spellings to try when a word has no entry: "carefully" → "careful". */
export function simplerForms(word: string): string[] {
  const forms: string[] = [];
  const add = (form: string) => {
    if (form.length > 1 && form !== word && !forms.includes(form)) forms.push(form);
  };
  const undouble = (stem: string) => (/([b-df-hj-np-tv-z])\1$/.test(stem) ? stem.slice(0, -1) : stem);
  if (/['’]s$/.test(word)) add(word.slice(0, -2));
  if (word.endsWith('ies')) add(`${word.slice(0, -3)}y`);
  if (word.endsWith('es')) add(word.slice(0, -2));
  if (word.endsWith('s')) add(word.slice(0, -1));
  if (word.endsWith('ied')) add(`${word.slice(0, -3)}y`);
  if (word.endsWith('ed')) {
    add(word.slice(0, -1));
    add(word.slice(0, -2));
    add(undouble(word.slice(0, -2)));
  }
  if (word.endsWith('ing')) {
    add(word.slice(0, -3));
    add(`${word.slice(0, -3)}e`);
    add(undouble(word.slice(0, -3)));
  }
  if (word.endsWith('ly')) add(word.slice(0, -2));
  if (word.endsWith('er') || word.endsWith('est')) {
    const stem = word.replace(/(er|est)$/, '');
    add(stem);
    add(`${stem}e`);
    add(undouble(stem));
  }
  return forms;
}

/** The word without quotes, commas or brackets around it. */
export function cleanWord(text: string): string {
  return text
    .normalize('NFC')
    .replace(/[\u00AD\u200B-\u200F]/g, '')
    .replace(/[’‘]/g, "'")
    .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
}
