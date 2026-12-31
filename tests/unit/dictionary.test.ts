import assert from 'node:assert/strict';
import { test } from 'node:test';
import { lookUp } from '../../src/words/dictionary.ts';

test('"stones" does not show the meaning of "stone" twice', async (context) => {
  const pages: Record<string, string> = {
    stones: '== Noun ==\n# {{plural of|stone}}\n== Verb ==\n# {{third-person singular of|stone}}',
    stone:
      "== Noun ==\n# A '''stone''' is a hard, solid piece of earth.\n# A '''stone''' is a weight.",
  };
  context.mock.method(globalThis, 'fetch', async (address: string) => {
    const word = new URL(address).searchParams.get('page') ?? '';
    return Response.json(pages[word] ? { parse: { wikitext: pages[word] } } : {});
  });
  const entry = await lookUp('stones', 'en');
  assert.deepEqual(
    entry?.meanings.map((meaning) => meaning.from),
    ['plural of stone', 'plural of stone'],
  );
});

test('a second meaning about sex is not shown beside "bone"', async (context) => {
  const bone =
    "== Noun ==\n# '''Bones''' are the hard, white things inside your body.\n== Verb ==\n# When two man '''bone''', they have [[sex]].";
  context.mock.method(globalThis, 'fetch', async (address: string) =>
    address.includes('page=bone&')
      ? Response.json({ parse: { wikitext: bone } })
      : new Response(null, { status: 404 }),
  );
  const entry = await lookUp('bone', 'en');
  assert.deepEqual(
    entry?.meanings.map((meaning) => meaning.text),
    ['Bones are the hard, white things inside your body.'],
  );
});
