# Book Club

Read a PDF together in a [Free4Talk](https://www.free4talk.com) room. One person opens a book and
everyone sees the same page, on a phone or a laptop.

![Two people reading the same page. One of them marks a line and the other one sees it.](docs/screenshot.png)

**[Try it in your browser](https://immdipu.github.io/book-club/book-club)**

## Features

- **Find a book.** Search about 75,000 free books or look around by kind: love, philosophy, easy to
  read. Tap one, and it opens. There are classics in many languages, picture books and textbooks.
- **Read along.** The person who opened the app turns the pages. The others follow, or look around on
  their own and jump back.
- **Share control.** Give control to anyone in the room, and take it back at any time.
- **Highlight.** With control, everyone sees your highlights. Without it, only you do.
- **Tap a word** to see what it means, hear it, or translate it.
- **Listen together.** The app reads the book aloud and marks the sentence it is on. Pause it to talk,
  and go on with the same sentence.
- **Word quiz.** A sentence from the book with a missing word. Everyone picks from four answers.
- **Keep your favorites.** A book with a star stays on your shelf. Of the others, the last 20 stay.
- **A good reader when you are alone.** Large text, dark mode, search, bookmarks, and it remembers
  your page.

Six free classics come with the app, so nobody needs a PDF to try it.

## Run it

You need Node.js 22.18 or newer.

```bash
npm install
npm run dev
```

- http://localhost:5174 opens the app.
- http://localhost:5174/room opens a test room with three people side by side. It works like a real
  Free4Talk room, so you can try everything on your own.

## Test it

```bash
npm test
npm run test:room
```

`npm test` runs the unit tests. `npm run test:room` needs Google Chrome and plays through real
situations with several people in a room. `npm run test:built` does the same with the built app.

## How it works

There is no server. The app is a static site built with React, TypeScript, Vite, Zustand and pdf.js.
Free4Talk passes messages between the people in a room, and each device does its own work.

- **The PDF stays on the device of the person who opened it.** The others only get the pages being
  read. They are kept in memory and are gone when the app closes.
- **Free books are not sent at all.** Every device loads them from the app.
- **Found books are downloaded by the person who opens them,** and shared like a PDF of their own.
- **Reading aloud and the quiz send positions, not sound or text.** A message says "page 3, words 40
  to 52", and each device finds those words in its own copy.
- **When two people turn the page at the same time,** every device picks the same page by the same
  rule.

### Who can do what

Free4Talk rooms are open to strangers, so only the owner has control at first. The owner is the
person who opened Book Club in the room. They can give control to others, and others can ask for it
in the bar below the page or in the list of people.

|                                            | View     | Control      | Owner        |
| ------------------------------------------ | -------- | ------------ | ------------ |
| Look around, tap a word, answer the quiz   | yes      | yes          | yes          |
| Highlight                                  | only you | for everyone | for everyone |
| Remove a shared highlight                  | no       | for everyone | for everyone |
| Turn the page, start listening or the quiz | no       | for everyone | for everyone |
| Open or close the book, give control       | no       | no           | yes          |

The room reads one book at a time, and it closes when the owner leaves.

People can change the code on their own device, so every device checks each message it gets and
ignores what the sender is not allowed to do. The rules are in `src/room/permissions.ts`.

### Finding books

The list of books is part of the app, in `public/find`. So the search is fast, and what people type is
not sent to another site. It also finds a book when the words are not right: "sherlok homs", "mobydick",
"39 steps", or "hunchback of notre dame" for "Notre-Dame de Paris".

Searching needs little data: the popular books are one file of 0.1 MB, and each word that someone types
adds a small file with rarer books. A book itself is downloaded when someone taps it.

- **Classics** come from Project Gutenberg as EPUB files. The app reads the text and sets it on
  pages of its own, so it works like any other PDF.
- **Covers and drawings** are the real ones of the old books, where the library has them. About half of the
  popular books have a real cover, and the others get a coloured one. A book with many drawings can have
  25 MB, so the search shows the size.
- **Textbooks and picture books** come from OpenStax and Let's Read. They are PDFs already.

All of them are free to share: their copyright has ended in the USA, or their makers give them away
under a Creative Commons licence. The app marks the books that may still have copyright in other
countries. [More about the sources](scripts/find/SOURCES.md)

`node scripts/find/make-list.mjs <folder>` makes a new list.

### The voice

English books are read by [Phonon](https://huggingface.co/gradium/phonon-31m-en), a small speech
model that runs in the browser. It is a 70 MB download, so the app asks first. The download goes on
where it stopped when it is interrupted. Other languages, and devices that are too slow or have too
little memory, use the voice that comes with the device.

The list under **Aa → More voices** has twelve voices of the same model, so one more voice is only a file of
256 KB. They are not recordings of real people. The samples are in `public/voices`.

The first one in the list, [Chatterbox Turbo](https://huggingface.co/ResembleAI/chatterbox-turbo),
is a bigger model that can laugh. It is a 470 MB download and runs on the graphics card, so only
computers that can run it show it: Chrome or Edge, 8 GB of memory, and WebGPU with `shader-f16`.
Everyone else in the room hears the same sentences in Sterling's voice. The code is in
`src/voice/chatterbox.ts`, its worker and `chatterboxText.ts`.

### What is stored, and where

Books, highlights and settings stay in the browser, in Cache Storage. In an iframe, Safari deletes
IndexedDB and localStorage when it quits, but it keeps Cache Storage.

The app loads three things from other sites: word meanings from Wiktionary (only the word you tapped
is sent), the voice from Hugging Face, and the books and covers that you find with the search.

## Project layout

```text
src/
  book/     opening, saving and closing books
  pdf/      reading text, lines and words from a PDF
  find/     the search for free books, and turning a text into a PDF
  room/     messages between people, and who has control
  reader/   the reading screen
  voice/    reading aloud
  quiz/     the word quiz
  words/    dictionary and translations
  home/     the start screen
  ui/       small shared parts
  styles/
tests/      unit tests, and room tests with several people
dev/        the test room
scripts/    makes the free books, the list for the search, and the icon
book-club/  the built app that GitHub Pages serves
```

## Publish it

GitHub Pages serves `main`, so whatever is merged there is live a minute later. Nobody can push to it
directly. Every change goes through a branch and a pull request:

```bash
git switch -c my-change
npm run build
```

`npm run build` writes the app to `book-club/`. Commit that folder together with the code. The pull
request can be merged when the check is green: it runs all tests and makes sure that `book-club/` is
the build of this code.

To try a new version in a real room, add `?app-store-dev=true` to the room's address, open the App
Store and choose **Add New App**. The steps for the public store are in Free4Talk's
[Publish Guide](https://github.com/daoquangphuong/app-store/blob/main/Publish-Guide.md).

## Credits

- The six books in the app are in the public domain.
  [Where they come from](scripts/free-books/SOURCES.md)
- The books in the search: [Project Gutenberg](https://www.gutenberg.org),
  [OpenStax](https://openstax.org) and [Let's Read](https://letsreadasia.org) by The Asia Foundation.
  [Where they come from](scripts/find/SOURCES.md)
- Word meanings: [Wiktionary](https://www.wiktionary.org), CC BY-SA
- Licences of the libraries and fonts in the app: [licenses.md](book-club/licenses.md)
- Licences of the voice Chatterbox: [chatterbox-licenses.md](public/voices/chatterbox-licenses.md)

## License

Copyright (c) 2026 Dipu. All rights reserved. You can use the app for free, but you may not copy the
code or publish it as your own. See [LICENSE](LICENSE).
