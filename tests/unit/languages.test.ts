import assert from 'node:assert/strict';
import { test } from 'node:test';
import { guessLanguage, isEnglish, languageOf } from '../../src/words/languages.ts';

test('the language of a page is guessed from small words', () => {
  assert.equal(
    guessLanguage('It was the best of the times and he was with the king'.split(' ')),
    'en',
  );
  assert.equal(
    guessLanguage('El hombre que vive con los perros y las aves del rey'.split(' ')),
    'es',
  );
  assert.equal(guessLanguage(['快乐', '王子', '的', '雕像']), 'zh');
});

test('a word in another script than its page has a language of its own', () => {
  const arabic = 'كان الأمير السعيد فوق المدينة Oscar Wilde'.split(' ');
  assert.equal(languageOf('Wilde', arabic), 'en');
  assert.equal(languageOf('المدينة', arabic), 'ar');
  const english = 'The word كتاب is one of the first words that he learned'.split(' ');
  assert.equal(languageOf('كتاب', english), 'ar');
  assert.equal(languageOf('learned', english), 'en');
  const french = 'les 猫 et des 犬 dans une 家'.split(' ');
  assert.equal(languageOf('dans', ['猫', '犬', '家', '山', '川', ...french]), 'fr');
  assert.equal(languageOf('東京', 'これは です ねこ いぬ 東京 に'.split(' ')), 'ja');
  assert.equal(languageOf('1990', arabic), 'ar');
});

test('the human voice reads only English', () => {
  const english =
    'the old man went to the river and it was cold but he had a boat that was his and'.split(' ');
  const swedish =
    'det var en gång en gammal man som bodde vid havet och han hade ingen båt men han'.split(' ');
  assert.equal(isEnglish([...english, ...english, ...english]), true);
  assert.equal(isEnglish([...swedish, ...swedish, ...swedish]), false);
});
