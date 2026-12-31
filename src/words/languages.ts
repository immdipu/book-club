import { readSetting, saveSetting } from '../settings.ts';

/** Languages that many people on Free4Talk speak. The codes are those of Wiktionary, so Mandarin is "cmn". */
export const languages: { code: string; name: string }[] = [
  { code: 'ar', name: 'العربية' },
  { code: 'bn', name: 'বাংলা' },
  { code: 'my', name: 'မြန်မာ' },
  { code: 'cmn', name: '中文' },
  { code: 'nl', name: 'Nederlands' },
  { code: 'fr', name: 'Français' },
  { code: 'de', name: 'Deutsch' },
  { code: 'el', name: 'Ελληνικά' },
  { code: 'he', name: 'עברית' },
  { code: 'hi', name: 'हिन्दी' },
  { code: 'id', name: 'Bahasa Indonesia' },
  { code: 'it', name: 'Italiano' },
  { code: 'ja', name: '日本語' },
  { code: 'km', name: 'ខ្មែរ' },
  { code: 'ko', name: '한국어' },
  { code: 'ms', name: 'Bahasa Melayu' },
  { code: 'ne', name: 'नेपाली' },
  { code: 'fa', name: 'فارسی' },
  { code: 'pl', name: 'Polski' },
  { code: 'pt', name: 'Português' },
  { code: 'ro', name: 'Română' },
  { code: 'ru', name: 'Русский' },
  { code: 'es', name: 'Español' },
  { code: 'sw', name: 'Kiswahili' },
  { code: 'tl', name: 'Tagalog' },
  { code: 'ta', name: 'தமிழ்' },
  { code: 'te', name: 'తెలుగు' },
  { code: 'th', name: 'ไทย' },
  { code: 'tr', name: 'Türkçe' },
  { code: 'uk', name: 'Українська' },
  { code: 'ur', name: 'اردو' },
  { code: 'uz', name: 'Oʻzbekcha' },
  { code: 'vi', name: 'Tiếng Việt' },
];

const savedKey = 'my-language';

/** The language chosen before, or the one of the browser. Empty when that is not in the list. */
export function myLanguage(): string {
  const saved = readSetting(savedKey);
  if (saved !== null) return saved;
  const code = (navigator.language ?? '').toLowerCase().split('-')[0];
  if (code === 'zh') return 'cmn';
  return languages.some((language) => language.code === code) ? code : '';
}

export const chooseLanguage = (code: string) => saveSetting(savedKey, code);

const commonWords: Record<string, string[]> = {
  en: ['the', 'and', 'of', 'to', 'was', 'that', 'with', 'he', 'it', 'is'],
  es: ['el', 'los', 'que', 'una', 'con', 'por', 'las', 'como', 'y', 'del'],
  fr: ['le', 'les', 'des', 'est', 'une', 'dans', 'pas', 'et', 'vous', 'du'],
  de: ['der', 'die', 'und', 'das', 'ist', 'nicht', 'ein', 'ich', 'mit', 'den'],
  pt: ['os', 'uma', 'não', 'com', 'para', 'é', 'do', 'da', 'em', 'ele'],
  it: ['il', 'che', 'di', 'una', 'non', 'per', 'è', 'gli', 'con', 'della'],
  nl: ['het', 'een', 'van', 'niet', 'zijn', 'op', 'dat', 'ik', 'maar', 'met'],
  tr: ['bir', 've', 'bu', 'için', 'ile', 'çok', 'ne', 'gibi', 'daha', 'var'],
  id: ['yang', 'dan', 'di', 'itu', 'dengan', 'untuk', 'tidak', 'ini', 'dari', 'ke'],
  vi: ['và', 'của', 'là', 'không', 'một', 'có', 'người', 'những', 'được', 'cho'],
};

const scripts: [RegExp, string][] = [
  [/\p{Script=Hiragana}|\p{Script=Katakana}/u, 'ja'],
  [/\p{Script=Hangul}/u, 'ko'],
  [/\p{Script=Han}/u, 'zh'],
  [/\p{Script=Arabic}/u, 'ar'],
  [/\p{Script=Devanagari}/u, 'hi'],
  [/\p{Script=Cyrillic}/u, 'ru'],
  [/\p{Script=Thai}/u, 'th'],
  [/\p{Script=Greek}/u, 'el'],
  [/\p{Script=Hebrew}/u, 'he'],
  [/\p{Script=Bengali}/u, 'bn'],
];

/** Guesses the language of a page from its script and its most common words. English when nothing fits better. */
export function guessLanguage(words: string[]): string {
  const sample = words.slice(0, 400).map((word) => word.toLowerCase().replace(/[^\p{L}]/gu, ''));
  const text = sample.join(' ');
  for (const [script, language] of scripts) {
    const hits = sample.filter((word) => script.test(word)).length;
    if (hits > sample.length * 0.3) return language;
  }
  if (!text) return 'en';

  let best = 'en';
  let bestCount = 0;
  for (const [language, common] of Object.entries(commonWords)) {
    const count = sample.filter((word) => common.includes(word)).length;
    if (count > bestCount) {
      best = language;
      bestCount = count;
    }
  }
  return best;
}

/** Stricter than guessLanguage(), which also takes Polish or Swedish for English because nothing fits better. */
export function isEnglish(words: string[]): boolean {
  if (guessLanguage(words) !== 'en') return false;
  const sample = words.slice(0, 400);
  const known = sample.filter((word) => commonWords.en.includes(word.toLowerCase())).length;
  return sample.length < 40 || known > sample.length * 0.05;
}

const latin = /\p{Script=Latin}/u;

/** The language of some words on a page. An English word on an Arabic page is English, and the other way round. */
export function languageOf(text: string, pageWords: string[]): string {
  const pageLanguage = guessLanguage(pageWords);
  const pageScript = scripts.find(([, language]) => language === pageLanguage)?.[0] ?? latin;
  if (pageScript.test(text)) return pageLanguage;
  if (latin.test(text)) return guessLanguage(pageWords.filter((word) => latin.test(word)));
  const textLanguage = scripts.find(([script]) => script.test(text))?.[1];
  // Japanese also uses Chinese characters.
  if (!textLanguage || (textLanguage === 'zh' && pageLanguage === 'ja')) return pageLanguage;
  return textLanguage;
}
