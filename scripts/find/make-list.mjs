// Makes the list of books that people can search on the start screen, in public/find.
//   node scripts/find/make-list.mjs <folder>
// The catalogues and the covers are downloaded into that folder, about 500 MB. What is there already is used again.
import { spawn } from 'node:child_process';
import { createWriteStream, existsSync } from 'node:fs';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { popularCount, rareFile, startOf } from '../../src/find/bookList.ts';
import { maxWholeSize, zipAddress } from '../../src/find/getBook.ts';
import { philosophy } from '../../src/find/philosophy.ts';
import { topics } from '../../src/find/topics.ts';
import { fold, keyWords, wordsOf } from '../../src/find/words.ts';
import { downloadCovers, makeSmallCovers, namedCovers } from './covers.mjs';

const folder = process.argv[2];
if (!folder) throw new Error('Which folder? node scripts/find/make-list.mjs <folder>');
const output = join(import.meta.dirname, '../../public/find');

async function download(url, name) {
  const file = join(folder, name);
  if (!existsSync(file)) {
    console.log('Downloading', url);
    const response = await fetch(url);
    if (!response.ok) throw new Error(`${url} answered ${response.status}`);
    await pipeline(response.body, createWriteStream(`${file}.part`));
    await rename(`${file}.part`, file);
  }
  return file;
}
const readText = async (url, name) => readFile(await download(url, name), 'utf8');
const readJson = async (url, name) => JSON.parse(await readText(url, name));
const readTable = async (url, name) =>
  (await readText(url, name))
    .trim()
    .split(/\r?\n/)
    .slice(1)
    .map((row) => row.slice(1, -1).split('","'));

// ---- The texts of Project Gutenberg

const decode = (text) =>
  text
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');

function readRecord(xml) {
  const first = (pattern) => decode(xml.match(pattern)?.[1] ?? '').trim();
  const all = (pattern) => [...xml.matchAll(pattern)].map((match) => decode(match[1]));
  const people = [
    ...xml.matchAll(/<(dcterms:creator|marcrel:\w+)>\s*<pgterms:agent[\s\S]*?<\/\1>/g),
  ].map(([agent, role]) => ({
    role,
    name: decode(agent.match(/<pgterms:name>([^<]*)/)?.[1] ?? ''),
    death: Number(agent.match(/<pgterms:deathdate[^>]*>(-?\d+)/)?.[1] ?? NaN),
  }));
  return {
    id: Number(first(/<pgterms:ebook rdf:about="ebooks\/(\d+)"/)),
    title: first(/<dcterms:title>([^<]*)/),
    otherNames: all(/<dcterms:alternative>([^<]*)/g),
    rights: first(/<dcterms:rights>([^<]*)/),
    type: first(/<dcterms:type>[\s\S]*?<rdf:value>([^<]*)/),
    language: first(/<dcterms:language>[\s\S]*?<rdf:value[^>]*>([^<]*)/),
    downloads: Number(first(/<pgterms:downloads[^>]*>(\d+)/)),
    ease: parseFloat(first(/Reading ease score: (-?[\d.]+)/)),
    subjects: [
      ...all(/<pgterms:bookshelf>[\s\S]*?<rdf:value>([^<]*)/g),
      ...all(/<dcterms:subject>[\s\S]*?<rdf:value>([^<]*)/g),
    ]
      .join('\n')
      .toLowerCase(),
    people,
  };
}

async function readCatalogue() {
  const file = await download(
    'https://www.gutenberg.org/cache/epub/feeds/rdf-files.tar.bz2',
    'rdf-files.tar.bz2',
  );
  const { stdout } = spawn('tar', ['-xOjf', file], { stdio: ['ignore', 'pipe', 'inherit'] });
  const records = [];
  let rest = '';
  for await (const chunk of stdout.setEncoding('utf8')) {
    const parts = (rest + chunk).split('</rdf:RDF>');
    rest = parts.pop();
    for (const part of parts) records.push(readRecord(part));
  }
  return records;
}

// The app has no letters for these.
const otherAlphabets = 'zh ja ko ar fa he yi hi bn ta te ur sa bo iu'.split(' ');
// Where copyright lasts for the life of the author and 70 years, the works of these people are not free yet.
const protectedSince = new Date().getFullYear() - 70;

function isWanted({ title, rights, type, language, subjects }) {
  return (
    type === 'Text' &&
    // A few hundred books are still under copyright, and only their author may give them away.
    rights === 'Public domain in the USA.' &&
    title !== '' &&
    // Lists and collections of their own.
    !title.includes('Project Gutenberg') &&
    !otherAlphabets.includes(language) &&
    // Not for a room full of strangers.
    !subjects.includes('category: sexuality & erotica')
  );
}

/** "Doyle, Arthur Conan, Sir" becomes "Arthur Conan Doyle". */
function readableName(name) {
  const [last, first] = name.replace(/\s*\([^)]*\)/g, '').split(', ');
  const isTitle =
    /^(\d|active\b|emperor\b|sir\b|graf\b|saint\b|jr\b|duc\b|baron|lady\b|comte|marquis|king |of )/i;
  return first && !isTitle.test(first) ? `${first} ${last}` : last;
}

function authorOf(people) {
  const names = people
    .filter(
      ({ role, name }) =>
        role === 'dcterms:creator' && !/^(various|unknown|anonymous)$/i.test(name),
    )
    .map(({ name }) => readableName(name));
  return names.length > 2 ? `${names[0]} and others` : names.join(' and ');
}

const maxTitle = 110;

function shortTitle(title) {
  const line = title
    .split(/[\r\n]/)[0]
    // A mark between title and subtitle that librarians use.
    .replace(/\s*:? *\$b\s*/g, ': ')
    .replace(/\s+/g, ' ')
    .trim();
  if (line.length <= maxTitle) return line;
  return `${line.slice(0, line.lastIndexOf(' ', maxTitle)).replace(/[,;:.]$/, '')}…`;
}

/** One sign for each thing to know about a book. */
function marksOf({ ease, people, subjects }) {
  let marks = '';
  if (ease >= 80) marks += '+';
  // The pictures are not shown in the app, so it does not matter who drew them.
  if (people.some(({ role, death }) => role !== 'marcrel:ill' && death >= protectedSince))
    marks += '!';
  for (const { letter, pattern } of topics) {
    if (pattern?.test(subjects)) marks += letter;
  }
  return marks;
}

// ---- Where the files are

const dataset = 'https://huggingface.co/datasets/flymin/Project_Gutenberg_EPUB/resolve/main';

/**
 * The books are inside 26 large ZIP files, which are not compressed. So a book is a range of bytes in one of them, and
 * the app can download just that range. The ZIPs hold the books in the order of their numbers, and inside a ZIP they are
 * sorted like words: 1, 10, 100, 1000. Every book has an entry for its folder and one for its file.
 */
async function findPlaces() {
  const zips = await readTable(
    `${dataset}/Project_Gutenberg_EPUB_images-zip-manifest-20260708-125254.csv`,
    'zip-manifest.csv',
  );
  const files = (
    await readTable(
      `${dataset}/Project_Gutenberg_EPUB_images-manifest-20260708-125254.csv`,
      'epub-manifest.csv',
    )
  )
    .map(([, id, , path, , size]) => ({ id: Number(id), path, size: Number(size) }))
    .filter(({ id }) => id > 0)
    .sort((a, b) => a.id - b.id);

  const headerSize = 30;
  const places = new Map();
  let start = 0;
  for (const [, , , batch, fileCount] of zips) {
    const zip = Number(batch);
    if (!zip) continue;
    const inside = files.slice(start, (start += Number(fileCount)));
    inside.sort((a, b) => (String(a.id) < String(b.id) ? -1 : 1));
    let at = 0;
    for (const { id, path, size } of inside) {
      at += headerSize + `${id}/`.length + headerSize + path.length;
      if (size > 0) places.set(id, [zip, at, size]);
      at += size;
    }
  }
  return places;
}

/** Copies of the same books on GitHub, for the day the first place is gone. */
async function findCopies() {
  const table = await readText(
    'https://raw.githubusercontent.com/gitenberg-dev/gitberg/master/gitenberg/data/GITenberg_repo_list.tsv',
    'repos.tsv',
  );
  return new Map(
    table.split(/\r?\n/).map((row) => {
      const [id, name] = row.split('\t');
      return [Number(id), name];
    }),
  );
}

// ---- Books that are ready as a PDF

/** Easy English picture books. Each one has a licence of its own. */
async function readPictureBooks() {
  const search = 'https://letsreadasia.org/api/book/elastic/search/?searchText=&limit=100';
  const english = '4846240843956224';
  const books = [];
  let cursor = '';
  for (let part = 1; cursor !== null; part += 1) {
    const url = `${search}&lId=${english}${cursor && `&cursor=${cursor}`}`;
    const answer = await readJson(url, `lets-read-${part}.json`);
    books.push(...answer.other);
    cursor = answer.cursorWebSafeString ?? null;
  }
  return books
    .filter(({ license, pdfUrl }) => license?.startsWith('CC-') && pdfUrl?.potraitUrl)
    .map((book) => [
      `lets-read/${book.id}`,
      shortTitle(book.name),
      'Let’s Read',
      '',
      '+A',
      '',
      book.pdfUrl.potraitUrl,
      book.thumborCoverImageUrl,
    ]);
}

/** A phone may not have enough memory for more. */
const maxMegabytes = 100;

async function readTextbooks() {
  const fields = 'title,book_state,license_name,high_resolution_pdf_url';
  const books = [];
  for (const offset of [0, 100]) {
    const url = `https://openstax.org/apps/cms/api/v2/pages/?type=books.Book&fields=${fields}&limit=100&offset=${offset}`;
    books.push(...(await readJson(url, `openstax-${offset}.json`)).items);
  }
  const free = books.filter(
    (book) =>
      book.book_state === 'live' &&
      book.high_resolution_pdf_url &&
      book.license_name?.startsWith('Creative Commons'),
  );
  const rows = await Promise.all(
    free.map(async (book) => {
      const url = book.high_resolution_pdf_url;
      const answer = await fetch(url, { method: 'HEAD' });
      const megabytes = Math.round(Number(answer.headers.get('content-length')) / 1e6);
      // Their covers are not free, so there is none.
      return [`openstax/${book.meta.slug}`, book.title, 'OpenStax', '', 'B', megabytes, url, ''];
    }),
  );
  return rows.filter((row) => row[5] <= maxMegabytes);
}

// ---- The files

// A row of the list has these columns, with tabs between them:
//   number or name, title, writer or library, language if not English, marks, size in megabytes if it is large
// and for a book that is ready as a PDF also:
//   address of the PDF, address of the cover
// and a popular book can have other names in the last column, which the search also finds.

const places = await findPlaces();
const copies = await findCopies();
const names = new Set();

/** People see this before they tap a book with many pictures. */
function megabytesOf(id) {
  const [, , size] = places.get(id);
  return size >= 2e6 && size <= maxWholeSize ? Math.round(size / 1e6) : '';
}

/** In place of a title in the catalogue that is hard to recognise. The search finds the book by both. */
const clearTitles = {
  59: 'Discourse on the Method',
  216: 'Tao Te Ching',
  2017: 'Dhammapada',
  2388: 'Bhagavad Gita',
  7297: 'Ramanuja on the Vedanta Sutras',
  16295: 'Shankara on the Vedanta Sutras',
  35895: 'The Gospel of Buddha',
  45109: 'Enchiridion',
  72368: 'Jnana Yoga, Part II',
};

const otherNames = new Map();
/** Names that people use, and the catalogue does not know. */
const moreNames = {
  10: 'Holy Bible',
  31: 'Oedipus Rex',
  128: '1001 Nights',
  174: 'The Portrait of Dorian Gray',
  996: 'Don Quijote',
  1524: 'Hamlet, Prince of Denmark',
  2800: 'Quran',
  4507: 'As a Man Thinks',
  7178: 'In Search of Lost Time / Remembrance of Things Past',
  27673: 'Oedipus Rex',
  34206: '1001 Nights / Arabian Nights',
  51252: '1001 Nights / Arabian Nights',
};

/** Such as "The Hunchback of Notre Dame" for "Notre-Dame de Paris". Only those that help the search. */
function otherNamesOf(id, title) {
  const known = new Set(wordsOf(title));
  return [...otherNames.get(id), moreNames[id] ?? '']
    .filter((name) => name !== '')
    .map((name) => name.replace(/ \(Novel\)|\. English$/g, '').replace(/\s+/g, ' '))
    .filter((name) => keyWords(name).some((word) => !known.has(word)))
    .join(' / ');
}

const catalogue = await readCatalogue();
for (const record of catalogue) {
  otherNames.set(record.id, [...record.otherNames]);
  const clearTitle = clearTitles[record.id];
  if (!clearTitle) continue;
  otherNames.get(record.id).push(shortTitle(record.title));
  record.title = clearTitle;
}
const books = catalogue
  .filter((record) => isWanted(record) && places.has(record.id))
  .sort((a, b) => b.downloads - a.downloads || a.id - b.id)
  .map((record) => [
    record.id,
    shortTitle(record.title),
    authorOf(record.people),
    record.language === 'en' ? '' : record.language,
    marksOf(record),
    megabytesOf(record.id),
  ])
  // Many books are there more than once. The first one is the one that most people read.
  .filter(([, title, author, language]) => {
    const name = fold(`${title}\n${author}\n${language}`);
    return !names.has(name) && names.add(name);
  });
const ready = [...(await readTextbooks()), ...(await readPictureBooks())];

// Everybody who searches downloads the popular books, so there are not many picture books among them.
const popularPdfs = ready.slice(0, 300);
const shownBooks = new Set(philosophy.flatMap(({ books }) => books));
const isPopular = ([id], place) => place < popularCount - popularPdfs.length || shownBooks.has(id);
const popularTexts = books.filter(isPopular);

const originals = join(folder, 'covers');
await downloadCovers(
  popularTexts.map(([id]) => {
    const [zip, start, size] = places.get(id);
    return [id, zipAddress(zip), start, size];
  }),
  originals,
);
const withCover = await makeSmallCovers(
  popularTexts.map(([id]) => id).filter((id) => !namedCovers.has(id)),
  originals,
  join(output, 'covers'),
);
for (const book of popularTexts) {
  const names = otherNamesOf(book[0], book[1]);
  if (names) book.push('', '', names);
  if (withCover.has(book[0])) book[4] += '#';
  if (namedCovers.has(book[0])) book[4] += '-';
}
const popular = [...popularTexts.slice(0, 1000), ...popularPdfs, ...popularTexts.slice(1000)];
const rare = [
  ...ready.slice(popularPdfs.length),
  ...books.filter((book, place) => !isPopular(book, place)),
];

/** Puts a rare book into the group of every word in its title and name, as long as there is space. */
function groupByWords(rows) {
  const maxInGroup = 300;
  const counts = new Map();
  for (const [, title, author] of rows) {
    for (const word of keyWords(`${title} ${author}`)) {
      counts.set(word, (counts.get(word) ?? 0) + 1);
    }
  }
  const rarest = (text) => keyWords(text).sort((a, b) => counts.get(a) - counts.get(b))[0];

  const groups = new Map();
  for (const row of rows) {
    const [, title, author] = row;
    const words = keyWords(`${title} ${author}`);
    // These two always find the book, also when the group is full.
    const sure = [rarest(title), rarest(author)].filter(Boolean);
    for (const start of new Set([...words, ...sure].map(startOf))) {
      if (!groups.has(start)) groups.set(start, []);
      const group = groups.get(start);
      const isSure = sure.some((word) => startOf(word) === start);
      if (isSure || group.length < maxInGroup) group.push(row);
    }
  }
  return groups;
}

const rareFiles = new Map();
for (const [start, rows] of groupByWords(rare)) {
  const name = rareFile(start);
  if (!rareFiles.has(name)) rareFiles.set(name, new Set());
  for (const row of rows) rareFiles.get(name).add(row);
}

const toText = (rows) => [...rows].map((row) => row.join('\t')).join('\n');
for (const name of ['places', 'rare']) {
  await rm(join(output, name), { recursive: true, force: true });
  await mkdir(join(output, name), { recursive: true });
}
await writeFile(join(output, 'popular.txt'), toText(popular));
for (const [name, rows] of rareFiles) await writeFile(join(output, name), toText(rows));

for (const [group, rows] of Map.groupBy(books, ([id]) => Math.floor(id / 1000))) {
  const entries = rows.map(([id]) => [id, [...places.get(id), copies.get(id) ?? '']]);
  await writeFile(
    join(output, `places/${group}.json`),
    JSON.stringify(Object.fromEntries(entries)),
  );
}
console.log(books.length, 'texts,', ready.length, 'PDFs,', withCover.size, 'covers');
