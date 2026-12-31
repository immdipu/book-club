import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  baseWord,
  cleanWord,
  plainText,
  readSimpleEntry,
  readTranslations,
  simplerForms,
  sortOutRudeMeanings,
} from '../../src/words/wikitext.ts';

test('wiki markup becomes plain words', () => {
  assert.equal(
    plainText(
      "If '''curious''', it is [[strange]] or [[unusual|odd]].<ref>x</ref> {{sense|a {{b}}}}",
    ),
    'If curious, it is strange or odd.',
  );
  assert.equal(
    plainText('This prevents it from {{r|decompos|ing}}.'),
    'This prevents it from decomposing.',
  );
});

test('meanings are read from Simple English Wiktionary', () => {
  const { meanings } = readSimpleEntry(
    "=== Pronunciation ===\n* {{IPA|x}}\n== Adjective ==\n{{adj}}\n# If someone is '''curious''', they ask a lot.\n#: ''an example''\n# It is [[strange]].\n=== Related words ===\n* [[curio]]",
  );
  assert.deepEqual(meanings, [
    { kind: 'Adjective', text: 'If someone is curious, they ask a lot.', isRude: false },
    { kind: 'Adjective', text: 'It is strange.', isRude: false },
  ]);
});

test('forms lead to their base word', () => {
  assert.equal(baseWord('# The {{plural of|rabbit}}'), 'rabbit');
  assert.equal(baseWord("# ''The plural form of '''[[rabbit]]'''''"), 'rabbit');
  assert.equal(baseWord('# {{past tense of|lang=en|go}}'), 'go');
  assert.equal(baseWord('# A small animal.'), null);
  assert.ok(simplerForms('stopped').includes('stop'));
  assert.ok(simplerForms('carried').includes('carry'));
  assert.ok(simplerForms('making').includes('make'));
});

test('a changed word knows its base word and its kind', () => {
  const page =
    '== Noun ==\n{{noun|leaf|leaves}}\n# {{plural of|leaf}}\n== Verb ==\n# {{third-person singular of|leave}}\n# To [[go]] away.';
  const { meanings, forms } = readSimpleEntry(page);
  assert.deepEqual(forms, [
    { kind: 'Noun', how: 'plural', base: 'leaf' },
    { kind: 'Verb', how: 'form', base: 'leave' },
  ]);
  assert.deepEqual(meanings, [{ kind: 'Verb', text: 'To go away.', isRude: false }]);
});

test('translations fit the kind of word on screen', () => {
  const page =
    '===Adjective===\n====Translations====\n* Vietnamese: {{t+|vi|cuối cùng}}\n===Verb===\n====Translations====\n* Vietnamese: {{t|vi|kéo dài}}';
  assert.deepEqual(readTranslations(page, 'vi', 'Verb'), ['kéo dài']);
  assert.deepEqual(readTranslations(page, 'vi', 'Noun'), ['cuối cùng', 'kéo dài']);
  assert.deepEqual(readTranslations('* Vietnamese: {{t+|vi|sư tử}}, {{t|vi|獅子}}', 'vi'), [
    'sư tử',
  ]);
});

test('translations are found by language code', () => {
  const page =
    '* Spanish: {{t+|es|curioso|m}}, {{t|es|raro}}\n* Vietnamese: {{t+|vi|tò mò}}\n*: Mandarin: {{t+|cmn|好奇|tr=hàoqí}}';
  assert.deepEqual(readTranslations(page, 'es'), ['curioso', 'raro']);
  assert.deepEqual(readTranslations(page, 'cmn'), ['好奇']);
  assert.deepEqual(readTranslations(page, 'fr'), []);
});

test('translations keep only the words of a link', () => {
  const line = '* Arabic: {{t|ar|[[يَنْبَغِي]] [[أَنْ]]}}, {{t|ar|[[مفروض|اَلْمَفْرُوض]] [[أَنْ]]|tr=x}}';
  assert.deepEqual(readTranslations(line, 'ar'), ['يَنْبَغِي أَنْ', 'اَلْمَفْرُوض أَنْ']);
});

test('translations of rare senses are left out', () => {
  const senses = [
    '* Spanish: conditional tense',
    '* Spanish: {{t|es|uno}}',
    '* French: {{t|fr|un}}',
    '* Spanish: {{t|es|por favor}}',
  ];
  const tables = senses.map((line) => `{{trans-top|sense}}\n${line}\n{{trans-bottom}}`).join('\n');
  assert.deepEqual(readTranslations(`===Verb===\n====Translations====\n${tables}`, 'es', 'Verb'), [
    'uno',
  ]);
  const second = `===Verb===\n${tables}\n===Noun===\n{{trans-top|x}}\n* Spanish: {{t|es|dos}}`;
  assert.deepEqual(readTranslations(second, 'es', 'Noun'), ['dos']);
  const twoVerbs = `===Verb===\n${tables}\n===Verb===\n{{trans-top|to put in cans}}\n* Spanish: {{t|es|enlatar}}`;
  assert.deepEqual(readTranslations(twoVerbs, 'es', 'Verb'), ['uno']);
});

test('words lose the quotes and commas around them', () => {
  assert.equal(cleanWord('“Oh,'), 'Oh');
  assert.equal(cleanWord('don’t!”'), "don't");
  assert.equal(cleanWord('—'), '');
});

test('words keep the vowel signs of Hindi and Thai, and lose those of Arabic, as in dictionaries', () => {
  assert.equal(cleanWord('के,'), 'के');
  assert.equal(cleanWord('“นี้”'), 'นี้');
  assert.equal(cleanWord('أيضاً،'), 'أيضا');
});

test('the harmless meaning of an old word stands alone', () => {
  const read = (page: string) => sortOutRudeMeanings(readSimpleEntry(page).meanings);
  const textOf = (page: string) => read(page).map((meaning) => meaning.text);
  // From the real entries for "cock", "faggot", "gay" and "ejaculate".
  const cock =
    "== Noun ==\n# {{countable}} A '''cock''' is a [[male]] [[chicken]]. {{syn|rooster}}\n# {{countable}} {{vulgar}} {{slang}} A '''cock''' is another word for a [[penis]].";
  assert.deepEqual(textOf(cock), ['A cock is a male chicken.']);
  const faggot =
    '== Noun ==\n# {{context|UK only}} A group of [[sticks]] tied together.\n# {{countable}} {{offensive}} An offensive word for a gay man.';
  assert.deepEqual(textOf(faggot), ['A group of sticks tied together.']);
  const gay =
    "== Adjective ==\n# {{lc|Happy}} or [[cheerful]].\n# {{context|can be offensive}} A '''gay''' person is usually a man attracted to males.";
  assert.equal(read(gay).length, 2, '"can be offensive" is still the usual word');
  const onlyRude = read(
    "== Noun ==\n# {{countable}} {{offensive}} '''Chink''' is an offensive word for an Asian person.",
  );
  assert.deepEqual(
    onlyRude.map((meaning) => meaning.isRude),
    [true],
    'a word that is only rude keeps its warning',
  );
  const nut =
    "== Noun ==\n# A '''nut''' is a kind of [[seed]].\n== Verb ==\n# {{intransitive}} {{vulgar}} {{slang}} If a man '''nuts''', he ejaculates.";
  assert.deepEqual(textOf(nut), ['A nut is a kind of seed.'], 'also when the rude one is a verb');
  const body = 'If you ejaculate, you eject semen from your penis.';
  const both = sortOutRudeMeanings([
    { kind: 'Verb', text: body },
    { kind: 'Verb', text: 'To say abruptly.' },
  ]);
  assert.deepEqual(
    both.map((meaning) => meaning.text),
    ['To say abruptly.', body],
  );
});

test('a rude translation is left out, also when there is no other', () => {
  const slang =
    '{{trans-top|slang: of sexual or gender minorities}}\n* Spanish: {{t|es|marica}}\n* Turkish: {{t|tr|kuir}}';
  const strange = '{{trans-top|strange}}\n* Spanish: {{t|es|extraño}}';
  assert.deepEqual(readTranslations(`===Adjective===\n${slang}\n${strange}`, 'es', 'Adjective'), [
    'extraño',
  ]);
  assert.deepEqual(
    readTranslations(`===Adjective===\n${slang}\n${strange}`, 'tr', 'Adjective'),
    [],
  );
  const condom =
    '===Noun===\n{{trans-top|flexible sleeve worn on the penis}}\n* Spanish: {{t+|es|condón}}';
  assert.deepEqual(
    readTranslations(condom, 'es', 'Noun'),
    ['condón'],
    'an ordinary word is not rude',
  );
});
