import assert from 'node:assert/strict';
import { test } from 'node:test';
import { guessLanguage } from '../../src/words/languages.ts';
import { baseWord, cleanWord, plainText, readSimpleEntry, readTranslations, simplerForms } from '../../src/words/wikitext.ts';

test('wiki markup becomes plain words', () => {
  assert.equal(plainText("If '''curious''', it is [[strange]] or [[unusual|odd]].<ref>x</ref> {{sense|a {{b}}}}"), 'If curious, it is strange or odd.');
});

test('meanings are read from Simple English Wiktionary', () => {
  const { meanings } = readSimpleEntry(
    "=== Pronunciation ===\n* {{IPA|x}}\n== Adjective ==\n{{adj}}\n# If someone is '''curious''', they ask a lot.\n#: ''an example''\n# It is [[strange]].\n=== Related words ===\n* [[curio]]",
  );
  assert.deepEqual(meanings, [
    { kind: 'Adjective', text: 'If curious, they ask a lot.' },
    { kind: 'Adjective', text: 'It is strange.' },
  ].map((one, index) => (index === 0 ? { ...one, text: 'If someone is curious, they ask a lot.' } : one)));
});

test('forms lead to their base word', () => {
  assert.equal(baseWord("# The {{plural of|rabbit}}"), 'rabbit');
  assert.equal(baseWord("# ''The plural form of '''[[rabbit]]'''''"), 'rabbit');
  assert.equal(baseWord('# {{past tense of|lang=en|go}}'), 'go');
  assert.equal(baseWord('# A small animal.'), null);
  assert.ok(simplerForms('stopped').includes('stop'));
  assert.ok(simplerForms('carried').includes('carry'));
  assert.ok(simplerForms('making').includes('make'));
});

test('a changed word knows its base word and its kind', () => {
  const page = '== Noun ==\n{{noun|leaf|leaves}}\n# {{plural of|leaf}}\n== Verb ==\n# {{third-person singular of|leave}}\n# To [[go]] away.';
  const { meanings, forms } = readSimpleEntry(page);
  assert.deepEqual(forms, [
    { kind: 'Noun', how: 'plural', base: 'leaf' },
    { kind: 'Verb', how: 'form', base: 'leave' },
  ]);
  assert.deepEqual(meanings, [{ kind: 'Verb', text: 'To go away.' }]);
});

test('translations fit the kind of word on screen', () => {
  const page = '===Adjective===\n====Translations====\n* Vietnamese: {{t+|vi|cuối cùng}}\n===Verb===\n====Translations====\n* Vietnamese: {{t|vi|kéo dài}}';
  assert.deepEqual(readTranslations(page, 'vi', 'Verb'), ['kéo dài']);
  assert.deepEqual(readTranslations(page, 'vi', 'Noun'), ['cuối cùng', 'kéo dài']);
  assert.deepEqual(readTranslations('* Vietnamese: {{t+|vi|sư tử}}, {{t|vi|獅子}}', 'vi'), ['sư tử']);
});

test('translations are found by language code', () => {
  const page = '* Spanish: {{t+|es|curioso|m}}, {{t|es|raro}}\n* Vietnamese: {{t+|vi|tò mò}}\n*: Mandarin: {{t+|cmn|好奇|tr=hàoqí}}';
  assert.deepEqual(readTranslations(page, 'es'), ['curioso', 'raro']);
  assert.deepEqual(readTranslations(page, 'cmn'), ['好奇']);
  assert.deepEqual(readTranslations(page, 'fr'), []);
});

test('translations keep only the words of a link', () => {
  const line = '* Arabic: {{t|ar|[[يَنْبَغِي]] [[أَنْ]]}}, {{t|ar|[[مفروض|اَلْمَفْرُوض]] [[أَنْ]]|tr=x}}';
  assert.deepEqual(readTranslations(line, 'ar'), ['يَنْبَغِي أَنْ', 'اَلْمَفْرُوض أَنْ']);
});

test('translations of rare senses are left out', () => {
  const senses = ['* Spanish: conditional tense', '* Spanish: {{t|es|uno}}', '* French: {{t|fr|un}}', '* Spanish: {{t|es|por favor}}'];
  const tables = senses.map((line) => `{{trans-top|sense}}\n${line}\n{{trans-bottom}}`).join('\n');
  assert.deepEqual(readTranslations(`===Verb===\n====Translations====\n${tables}`, 'es', 'Verb'), ['uno']);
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

test('the language of a page is guessed from small words', () => {
  assert.equal(guessLanguage('It was the best of the times and he was with the king'.split(' ')), 'en');
  assert.equal(guessLanguage('El hombre que vive con los perros y las aves del rey'.split(' ')), 'es');
  assert.equal(guessLanguage(['快乐', '王子', '的', '雕像']), 'zh');
});
