// Reads the parts we need out of Wiktionary pages. Pure text in, plain values out.

/**
 * `from` explains a changed word: "lasted" has the meaning of "last", so it says "past of last".
 * `isRude` is missing when the dictionary does not say.
 */
export type Meaning = { kind: string; text: string; from?: string; isRude?: boolean };
/** "lasted" is the past (how) of the verb (kind) "last" (base). */
export type Form = { kind: string; how: string; base: string };

const kinds = [
  'Noun',
  'Verb',
  'Adjective',
  'Adverb',
  'Pronoun',
  'Preposition',
  'Conjunction',
  'Interjection',
  'Determiner',
  'Proper noun',
  'Phrase',
  'Contraction',
  'Expression',
  'Auxiliary verb',
  'Number',
  'Article',
];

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
  if (/^(l|lc|link|m|mention|w|term)$/.test(form)) return values.at(-1) ?? '';
  // A link to the first part of a word: {{r|decompos|ing}}.
  if (/^(r|root|root word)$/.test(form)) return values.join('');
  return '';
}

const formOf =
  /\{\{\s*(?:[a-z -]*\b(?:of|form|past|plural|participle|tense)[a-z -]*)\|(?:lang=\w+\||en\|)?([^|}=]+)/i;

/** When an entry only says "plural of rabbit", gives back "rabbit". */
export function baseWord(line: string): string | null {
  const template = line.match(formOf);
  if (template) return plainText(template[1]).toLowerCase() || null;
  const sentence = line.match(
    /\b(?:plural(?: form)?|past tense(?: and past participle)?|past participle|present participle|third[- ]person singular[^.]*?|comparative(?: form)?|superlative(?: form)?|form)\s+of\s+(?:the (?:verb|noun|word)\s+)?(?:'{2,}|\[\[|")+([^'\]"|]+)/i,
  );
  return sentence ? sentence[1].trim().toLowerCase() : null;
}

const otherSpelling =
  /alternative|obsolete|archaic|dated|spelling|pronunciation|dialect|nonstandard|abbreviation|initialism|short|clipping|synonym|contraction/i;

/** Says in one school word how a form was made. "same" means another spelling, not a changed word. */
export function describeForm(description: string): string {
  if (otherSpelling.test(description)) return 'same';
  const known = ['plural', 'past', 'comparative', 'superlative'];
  return known.find((one) => description.toLowerCase().includes(one)) ?? 'form';
}

const headingOf = (line: string) => line.match(/^=+\s*([^=]+?)\s*=+\s*$/)?.[1].toLowerCase();
const kindOf = (heading: string) => kinds.find((one) => one.toLowerCase() === heading);

const rudeLabel =
  /\{\{(?:(?:context|label|lb)\|(?!can be)[^{}]*)?\b(?:vulgar|offensive|derogatory|pejorative|slur|taboo)\b/i;
const bodyWords =
  /\b(?:penis|vagina|vulva|anus|semen|testicles?|prostitute|(?:have|has|for) sex|sexual intercourse)\b/i;
export const isAboutBody = (meaning: Meaning) => bodyWords.test(meaning.text);

/**
 * Old books use harmless words that are rude today, such as "cock". The rude meanings only stay when they are the
 * usual ones, as for "cripple". The ones about the body come last: a "ride" is a journey first.
 */
export function harmlessFirst(meanings: Meaning[]): Meaning[] {
  const [first] = meanings;
  const hasHarmless = (kind: string) =>
    meanings.some((one) => one.kind === kind && one.isRude === false);
  const shown = meanings.filter(
    (one) => !one.isRude || (first.isRude !== false && !hasHarmless(one.kind)),
  );
  if (first.isRude) return shown;
  return [...shown.filter((one) => !isAboutBody(one)), ...shown.filter(isAboutBody)];
}

/** Meanings from Simple English Wiktionary, which is written for people learning English. */
export function readSimpleEntry(wikitext: string): { meanings: Meaning[]; forms: Form[] } {
  const meanings: Meaning[] = [];
  const forms: Form[] = [];
  let kind = '';
  for (const line of wikitext.split('\n')) {
    const heading = headingOf(line);
    if (heading) {
      kind = kindOf(heading) ?? '';
      continue;
    }
    const base = line.startsWith('{{') || line.startsWith('#') ? baseWord(line) : null;
    if (base) {
      forms.push({ kind, how: describeForm(line), base });
      continue;
    }
    if (!kind || !/^#\s*[^:*#\s]/.test(line)) continue;
    const text = plainText(line.slice(1));
    const isSexualSlang = line.includes('{{slang}}') && bodyWords.test(text);
    if (text.length > 2)
      meanings.push({ kind, text, isRude: rudeLabel.test(line) || isSexualSlang });
  }
  return { meanings, forms };
}

/** Later senses are rare ones. In its fifth, "would" is "por favor", and that helps nobody. */
const mostSenses = 3;
/** "queer" in an old book is "strange", and a rude translation would be worse than none. */
const rudeSense =
  /\b(?:vulgar|offensive|derogatory|slur)\b[^|}]*[:)]|(?:slang|informal)\b.*(?:sex|penis|testicle|buttocks)|\|(?:the )?(?:penis|buttocks)[|}]|have sex|act of sex|eject semen|ejaculat|expression of anger/i;

/**
 * Translations from the English Wiktionary, where they look like "* Spanish: {{t+|es|curioso}}".
 * They sit under "Verb", "Noun" and so on, and only the ones of the wanted kind fit the meaning on screen.
 */
export function readTranslations(
  wikitext: string,
  languageCode: string,
  wantedKind = '',
  most = 3,
): string[] {
  const found: { kind: string; text: string }[] = [];
  // The word may hold links, and links have bars of their own: {{t|ar|[[page|word]]}}.
  const wordPattern = '((?:\\[\\[[^\\]]*\\]\\]|[^|}])+)';
  const pattern = new RegExp(`\\{\\{t{1,2}\\+?(?:-check)?\\|${languageCode}\\|${wordPattern}`, 'g');
  let kind = '';
  // A word can have two "Verb" parts. The second one goes on counting: "can" as in "put in cans" is rare.
  const senses = new Map<string, number>();
  let isRude = false;
  for (const line of wikitext.split('\n')) {
    kind = kindOf(headingOf(line) ?? '') ?? kind;
    if (line.includes('{{trans-top')) {
      senses.set(kind, (senses.get(kind) ?? 0) + 1);
      isRude = rudeSense.test(line);
    }
    if (isRude || (senses.get(kind) ?? 0) > mostSenses) continue;
    for (const match of line.matchAll(pattern)) found.push({ kind, text: plainText(match[1]) });
  }
  const fitting = found.filter((one) => one.kind === wantedKind);
  // Vietnamese and Korean entries also list old Chinese letters, which few people read today.
  const readsChineseLetters = ['cmn', 'ja'].includes(languageCode);
  const words = (fitting.length > 0 ? fitting : found)
    .map((one) => one.text)
    .filter((text) => text && (readsChineseLetters || !/\p{Script=Han}/u.test(text)));
  return [...new Set(words)].slice(0, most);
}

/** True when the page keeps its translations on a page of their own, as very common words do. */
export const hasTranslationPage = (wikitext: string) =>
  /\{\{see translation subpage/i.test(wikitext);

/** Other spellings to try when a word has no entry: "carefully" → "careful". */
export function simplerForms(word: string): string[] {
  const forms: string[] = [];
  const add = (form: string) => {
    if (form.length > 1 && form !== word && !forms.includes(form)) forms.push(form);
  };
  const undouble = (stem: string) =>
    /([b-df-hj-np-tv-z])\1$/.test(stem) ? stem.slice(0, -1) : stem;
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
  return (
    text
      .normalize('NFC')
      // Dictionaries leave out the vowel signs of Hebrew and Arabic.
      .replace(/[\u00AD\u200B-\u200F\u0591-\u05BD\u05BF-\u05C7\u064B-\u0652\u0670]/g, '')
      .replace(/[’‘]/g, "'")
      .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{M}\p{N}]+$/gu, '')
  );
}
