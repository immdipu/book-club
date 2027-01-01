import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'node:test';
import { BookList, popularCount } from '../../src/find/bookList.ts';
import { philosophy } from '../../src/find/philosophy.ts';
import { distance, fold, keyWords, soundOf } from '../../src/find/words.ts';

const rows = [
  '1342\tPride and Prejudice\tJane Austen\t\tl',
  '84\tFrankenstein; or, The modern Prometheus\tMary Wollstonecraft Shelley\t\twx#\t3',
  '1661\tThe Adventures of Sherlock Holmes\tArthur Conan Doyle\t\t+ey',
  '158\tEmma\tJane Austen\t\tl',
  '135\tLes Misérables\tVictor Hugo\t\t!',
  '17489\tLes misérables Tome I: Fantine\tVictor Hugo\tfr\t+',
  '27\tLife of Jane Austen\tGoldwin Smith\t\tb',
  '2701\tMoby Dick; Or, The Whale\tHerman Melville\t\ta#',
  '558\tThe Thirty-Nine Steps\tJohn Buchan\t\te',
  '140\tThe Jungle\tUpton Sinclair\t\t',
  '236\tThe Jungle Book\tRudyard Kipling\t\tc#',
  '2610\tNotre-Dame de Paris\tVictor Hugo\t\t#\t\t\t\tThe Hunchback of Notre Dame',
  'openstax/psychology\tPsychology\tOpenStax\t\tB\t48\thttps://example.com/psychology.pdf\t',
];
const list = new BookList();
list.add(rows.join('\n'), 0);
const titles = (query: string) => list.search(query).books.map((book) => book.title);

it('finds books by title, writer and kind', () => {
  assert.deepEqual(titles('jane austen'), ['Pride and Prejudice', 'Emma', 'Life of Jane Austen']);
  assert.equal(titles('the adventures of sher')[0], 'The Adventures of Sherlock Holmes');
  assert.equal(titles('austen emma')[0], 'Emma');
  assert.deepEqual(titles('horror'), ['Frankenstein; or, The modern Prometheus']);
  assert.deepEqual(titles('french books'), ['Les misérables Tome I: Fantine']);
  assert.equal(titles('the jungle book')[0], 'The Jungle Book');
  assert.equal(titles('hunchback of notre dame')[0], 'Notre-Dame de Paris');
  assert.deepEqual(titles('harry potter'), []);
  assert.deepEqual(titles('  '), []);
});

it('finds what people mean when they type it in another way', () => {
  const ways = {
    mobydick: 'Moby Dick; Or, The Whale',
    'moby dik wale': 'Moby Dick; Or, The Whale',
    'franken stein': 'Frankenstein; or, The modern Prometheus',
    '39 steps': 'The Thirty-Nine Steps',
    'prid and prejudis': 'Pride and Prejudice',
    'sherlock holmes all stories': 'The Adventures of Sherlock Holmes',
  };
  for (const [typed, title] of Object.entries(ways)) assert.equal(titles(typed)[0], title, typed);
});

it('says when a book has only some of the words', () => {
  const found = list.search('moby duck returns');
  assert.equal(found.isOnlyClose, true);
  assert.equal(list.search('moby duck').isOnlyClose, false);
  // Every object has a "constructor", so a list of words must not be a plain object.
  assert.deepEqual(titles('constructor'), []);
});

it('shows the popular books of a kind', () => {
  const shown = (topic: string) => list.browse(topic).map((book) => book.id);
  assert.deepEqual(shown('a'), ['gutenberg/2701']);
  // A book without a real cover is not shown, unless it is a textbook.
  assert.deepEqual(shown('e'), []);
  assert.deepEqual(shown('B'), ['openstax/psychology']);
});

it('does not mind accents, capitals and typos', () => {
  assert.equal(titles('LES MISERABLES')[0], 'Les Misérables');
  assert.equal(titles('sherlok holms')[0], 'The Adventures of Sherlock Holmes');
  assert.equal(titles('frankenstien')[0], 'Frankenstein; or, The modern Prometheus');
  assert.equal(fold('L’Été\tŒuvres & Straße'), 'lete\toeuvres strasse');
  assert.equal(distance('holms', 'holmes', 2), 1);
  assert.equal(distance('cat', 'elephant', 2), 3);
  assert.equal(distance('teh', 'the', 2), 1);
  assert.equal(soundOf('shakspir'), soundOf('shakespeare'));
});

it('reads what is known about a book', () => {
  const [french] = list.search('fantine').books;
  assert.deepEqual(
    [french.id, french.language, french.isEasy, french.isFreeInUsaOnly, french.pdf],
    ['gutenberg/17489', 'fr', true, false, ''],
  );
  assert.equal(list.search('les miserables').books[0].isFreeInUsaOnly, true);
  const [textbook] = list.search('psychology').books;
  assert.equal(textbook.id, 'openstax/psychology');
  assert.equal(textbook.megabytes, 48);
  const [frankenstein] = list.search('frankenstein').books;
  assert.deepEqual([frankenstein.cover, frankenstein.megabytes], ['./find/covers/84.webp', 3]);
});

it('needs only small files to find a rare book', () => {
  const read = (name: string) =>
    readFileSync(join(import.meta.dirname, '../../public/find', name), 'utf8');
  assert.ok(read('popular.txt').split('\n').length >= popularCount);

  const title = 'The Adventures of Harry Richmond — Complete';
  assert.ok(!read('popular.txt').includes(title));
  const books = new BookList();
  books.add(read('popular.txt'), 0);
  for (const name of books.filesFor('adventurs harry richmond'))
    books.add(read(name), popularCount);
  const found = books.search('adventurs harry richmond').books.map((book) => book.title);
  assert.equal(found[0], title);
  // The book is in more than one of the files, but only once in the results.
  assert.equal(found.filter((name) => name === title).length, 1);
  assert.deepEqual(keyWords('He'), ['he']);
});

it('has all the philosophy books, and only free ones', () => {
  const file = join(import.meta.dirname, '../../public/find/popular.txt');
  const list = new BookList();
  list.add(readFileSync(file, 'utf8'), 0);
  for (const { name, books } of philosophy) {
    const shown = list.pick(books);
    assert.equal(shown.length, books.length, name);
    for (const book of shown) {
      assert.equal(book.language, '', book.title);
      assert.equal(book.isFreeInUsaOnly, false, book.title);
    }
  }
});
