# Book Club

Open a PDF inside a Free4Talk room and read it together. Everyone follows the reader, sees whose face is
on which page, and sees highlights as they are drawn. Tap a word for its meaning.

Try it alone: https://immdipu.github.io/book-club/book-club

A static site with no server of its own: Vite, React, TypeScript, Zustand and pdf.js.

## Run it

```bash
npm install
```

```bash
npm run dev
```

- http://localhost:5174 is the app alone.
- http://localhost:5174/room is a pretend Free4Talk room: three people in frames locked exactly like the real
  site. Add people, let them leave, minimize them, or make the line slow (see the top of `dev/room.html`).

## Test it

```bash
npm test
```

```bash
npm run test:room
```

`npm test` checks reading PDF text, room messages and the dictionary. `npm run test:room` plays whole
scenes with several people in Google Chrome. `npm run test:built` plays the same scenes with the built app.

## How reading together works

- There is one book on the table (`Table` in `src/room/messages.ts`), with the page the room is on and whose turn
  it is to read. The newest table wins, so everyone agrees.
- The PDF file never leaves the device of the person who opened it. Others get the words and a picture of
  the pages being read, keep them in memory only, and lose them when they close the app.
- Those pages go out in small pieces, and everyone confirms what arrived. Only a few pieces are ever on the way,
  so a slow line never fills up and voices have room.
- Free books are not sent at all. Every device loads them from the app.
- Highlights point at word numbers, so they fit both the page and the large-text view. A reaction (❤️ 😂 ❓) is a
  highlight with a mood.
- Listening together: the device of whoever has the turn sends the place of each sentence, and every device says it with
  its own voice (`src/reader/listening.ts`). No sound and no words are sent, so nobody can play anything else to the room.
- The voice that sounds human is made on the device too (`src/words/natural.ts`): a small model, [Phonon 31M](https://huggingface.co/gradium/phonon-31m-en)
  (Apache 2.0), speaks English in the browser without a server. It is about 70 MB, so people are asked first. It comes from
  Hugging Face once and stays in the browser. Other languages, weak devices and people who say no use the voice of the device.
- Word quiz: a sentence of the book with a gap, and four words of the same page to choose from. The device of whoever has
  the turn picks the questions (looked-up words first, then good words of the pages just read) and counts. Only page and
  word numbers are sent (`src/reader/quizzing.ts`), so nobody can put words of their own on the others' screens.
- Two people can act in the same moment. A new book counts more than passing the turn, and between two books the host's
  comes first. Everyone works this out by themselves and gets the same answer.

## Who may do what

Free4Talk rooms are open to strangers, so friendly people can join in, but nobody can take the book away from them.
The rules are in `src/room/who.ts`.

|                                                           | The host                           | Whoever has the turn | Everyone else                               |
| --------------------------------------------------------- | ---------------------------------- | -------------------- | ------------------------------------------- |
| Follow, look around on their own screen, highlight, react | yes                                | yes                  | yes                                         |
| Let the app read aloud to everyone                        | after taking the turn              | yes                  | no, but can turn it off for themselves      |
| Start or end a word quiz for everyone                     | yes, takes the turn with it        | yes                  | no, but can play or close it for themselves |
| Turn the page for the room                                | after taking the turn, at any time | yes                  | asks to read                                |
| Open another book for the room, or close this one         | yes                                | asks                 | asks                                        |
| Block someone, or take away anybody's highlight           | yes                                | no                   | no                                          |

- The host is whoever opened Book Club in the room (Free4Talk's `OWNER`). When they are gone, it is whoever opened the
  book. That person may also take the turn and change the book while the owner is there.
- While somebody reads the room's book, the host is the one who is asked about another book, also when they are looking
  at the shelf themselves. Only when they have put the app away does the question go to the others in charge.
- Nobody has to ask about a book that only they are reading.
- When both are gone, the others can go on by themselves, so nobody gets stuck. Then the reader stands in for the host.
  Whoever a stand-in blocks is free again when the stand-in leaves or the host is back.
- Anyone can change the app on their own device. So every device checks who sent a change: a new turn counts from the
  reader or somebody who may take the turn, a new book only in the sender's own name, and a block only from the host.
  Whatever a blocked person sends is ignored. Free4Talk writes the sender's name on each message, so that name can be
  trusted.
- One person cannot fill the room either: pages, answers and highlights have a limit per person.

## Where things are kept

Books, pages and highlights stay in the browser's Cache Storage. Safari empties IndexedDB and localStorage
in frames like Free4Talk's whenever it quits, but keeps Cache Storage. It only exists on https or localhost,
so a phone that opens the dev server by its network address can read, but not keep books.

Meanings and translations come from Wiktionary. Only the word that was tapped is sent there.

## Publish it

1. `npm run build` writes the finished app to `book-club/`. Commit and push that folder.
2. GitHub Pages serves the main branch. The app is at https://immdipu.github.io/book-club/book-club, and its App
   Path is `book-club`.
3. Try it in a real room: add `?app-store-dev=true` to the room's address, open the App Store there, choose **Add New
   App** and give it the address above. Then send Free4Talk the publishing email from their
   [Publish Guide](https://github.com/daoquangphuong/app-store/blob/main/Publish-Guide.md).

The free books and their sources are listed in `scripts/free-books/SOURCES.md`.
