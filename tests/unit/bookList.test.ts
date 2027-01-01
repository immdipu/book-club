import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'node:test';
import {
  BookList,
  distance,
  fold,
  keyWords,
  popularCount,
  rareFile,
  startOf,
} from '../../src/find/bookList.ts';

const rows = [
  '1342\tPride and Prejudice\tJane Austen\t\tl',
  '84\tFrankenstein; or, The modern Prometheus\tMary Wollstonecraft Shelley\t\twx#\t3',
  '1661\tThe Adventures of Sherlock Holmes\tArthur Conan Doyle\t\t+ey',
  '158\tEmma\tJane Austen\t\tl',
  '135\tLes Misérables\tVictor Hugo\t\t!',
  '17489\tLes misérables Tome I: Fantine\tVictor Hugo\tfr\t+',
  '27\tLife of Jane Austen\tGoldwin Smith\t\tb',
  'openstax/psychology\tPsychology\tOpenStax\t\tB\t48\thttps://example.com/psychology.pdf\t',
];
const list = new BookList();
list.add(rows.join('\n'), 0);
const titles = (query: string) => list.search(query).map((book) => book.title);

it('finds books by title, writer and kind', () => {
  assert.deepEqual(titles('jane austen'), ['Pride and Prejudice', 'Emma', 'Life of Jane Austen']);
  assert.equal(titles('the adventures of sher')[0], 'The Adventures of Sherlock Holmes');
  assert.equal(titles('austen emma')[0], 'Emma');
  assert.deepEqual(titles('horror'), ['Frankenstein; or, The modern Prometheus']);
  assert.deepEqual(titles('harry potter'), []);
  assert.deepEqual(titles('  '), []);
});

it('does not mind accents, capitals and typos', () => {
  assert.equal(titles('LES MISERABLES')[0], 'Les Misérables');
  assert.equal(titles('sherlok holms')[0], 'The Adventures of Sherlock Holmes');
  assert.equal(titles('frankenstien')[0], 'Frankenstein; or, The modern Prometheus');
  assert.equal(fold('L’Été\tŒuvres & Straße'), 'lete\toeuvres strasse');
  assert.equal(distance('holms', 'holmes', 2), 1);
  assert.equal(distance('cat', 'elephant', 2), 3);
});

it('reads what is known about a book', () => {
  const [french] = list.search('fantine');
  assert.deepEqual(
    [french.id, french.language, french.isEasy, french.isFreeInUsaOnly, french.pdf],
    ['gutenberg/17489', 'fr', true, false, ''],
  );
  assert.equal(list.search('les miserables')[0].isFreeInUsaOnly, true);
  const [textbook] = list.search('psychology');
  assert.equal(textbook.id, 'openstax/psychology');
  assert.equal(textbook.megabytes, 48);
  const [frankenstein] = list.search('frankenstein');
  assert.deepEqual([frankenstein.cover, frankenstein.megabytes], ['./find/covers/84.webp', 3]);
});

it('needs only small files to find a rare book', () => {
  const read = (name: string) =>
    readFileSync(join(import.meta.dirname, '../../public/find', name), 'utf8');
  assert.equal(read('popular.txt').split('\n').length, popularCount);

  const title = 'The Adventures of Harry Richmond — Complete';
  assert.ok(!read('popular.txt').includes(title));
  const files = keyWords('adventures harry richmond').map((word) => rareFile(startOf(word)));
  const rareBooks = new BookList();
  for (const name of files) rareBooks.add(read(name), popularCount);
  const found = rareBooks.search('adventures harry richmond').map((book) => book.title);
  assert.ok(found.includes(title));
  // The book is in more than one of the files, but only once in the results.
  assert.equal(found.filter((name) => name === title).length, 1);
  assert.deepEqual(keyWords('He'), ['he']);
});
