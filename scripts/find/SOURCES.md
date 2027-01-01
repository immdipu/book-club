# Where the books in the search come from

`make-list.mjs` reads the catalogues of three free libraries and keeps only the books that may be shared.
The app downloads a book from the places below when somebody opens it. It never changes a PDF.

The list itself is small for the people who search. They download `popular.txt` with 3,300 books (0.1 MB) when they tap
the search field, and for every word they type a file from `rare/` (about 10 KB) with the other books that have
that word. The small pictures of the covers have about 5 KB each, and only those on or near the screen are downloaded.

| Library                                                 | Books  | Kept only if                                      | The file comes from                      |
| ------------------------------------------------------- | ------ | ------------------------------------------------- | ---------------------------------------- |
| [Project Gutenberg](https://www.gutenberg.org)          | 75,522 | the catalogue says "Public domain in the USA."    | a copy of its EPUB files on Hugging Face |
| [OpenStax](https://openstax.org)                        | 50     | the licence is Creative Commons, and up to 100 MB | `assets.openstax.org`                    |
| [Let's Read](https://letsreadasia.org), Asia Foundation | 1,245  | the licence of the book begins with "CC-"         | `storage.googleapis.com/lets-read-asia`  |

## Project Gutenberg

- **The copyright has ended in the USA.** In countries where it lasts for the author's life plus 70 years,
  a book may not be free yet. The app says "may have copyright in your country" next to a book when its writer
  or translator died less than 70 years ago.
- **Its name is not in the books.** Their licence asks for that when a book is changed and shared. The app
  takes only the text and the drawings, removes the header, the licence and every line about Project Gutenberg, and
  sets the rest on new pages. `tests/unit/makePdf.test.ts` checks this.
- **Covers.** About half of the popular books have the real cover of an old edition. The others have one that
  Project Gutenberg has made, with its name on it, so the app draws a coloured cover for them. 17 real covers show
  the name too. They are in `named-covers.txt`, and these books also get a coloured one. Only the 2,700 popular
  books were checked for this, by reading the text on their covers. Some of the rarer books may have such a cover.
- **Large books.** Above 50 MB, the app downloads only the text and the cover, without the drawings.
- **Its own site is not used for downloads,** because it asks programs not to, and browsers may not read its
  files from another site. The app reads
  [a public copy on Hugging Face](https://huggingface.co/datasets/flymin/Project_Gutenberg_EPUB): 26 large ZIP
  files, of which it downloads only the bytes of one book. The files in `public/find/places` say which.
- **If that copy is gone,** the app tries the older copies on GitHub by [GITenberg](https://github.com/GITenberg).
- Left out: books that are still under copyright, erotica, and languages in letters that the font does not have,
  such as Chinese, Arabic and Hindi.

## OpenStax

Textbooks under CC BY or CC BY-NC-SA. The PDFs name their authors and their licence on the first pages. The covers
and the logo are not free to use, so the list shows neither.

## Let's Read

Short picture books in easy English. Each PDF names its makers and its licence.

## The font

The files in `public/find/fonts` are [Literata](https://github.com/googlefonts/literata), under the SIL Open Font
License. `make-fonts.mjs` turns them into the format that a PDF needs.
