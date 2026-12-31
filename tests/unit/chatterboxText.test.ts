import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { textForChatterbox } from '../../src/voice/chatterboxText.ts';

describe('text for Chatterbox', () => {
  const cases = {
    '“Ha! ha!” said the Mouse.': '"[laugh]" said the Mouse.',
    '“Ha ha ha! Oh, that is wonderful!” she laughed.':
      '"Ha ha ha! Oh, that is wonderful! [laugh]" she laughed.',
    '“Hahaha,” he said.': '"[laugh]" he said.',
    '“How queer!” the old King chuckled.': '"How queer! [laugh]" the old King chuckled.',
    '“Ha! Have you seen him?”': '"Ha! Have you seen him?".',
    'The Fox laughed at the Crow.': 'The Fox laughed at the Crow.',
    'and he said: “It’s late…”': 'And he said, "It\'s late, ".',
    'THE END': 'THE END.',
  };
  for (const [sentence, expected] of Object.entries(cases)) {
    it(sentence, () => assert.equal(textForChatterbox(sentence), expected));
  }
});
