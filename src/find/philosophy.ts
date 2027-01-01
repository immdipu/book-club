// The philosophy books that people see before they type. The most read ones in the catalogue are not the best start, so
// these are picked by hand. Only books that are free in nearly every country are here: as far as the catalogue knows,
// their writers and translators died more than 70 years ago.

/** The numbers are those of Project Gutenberg. make-list.mjs puts all of these books into popular.txt. */
export const philosophy = [
  {
    name: 'Ancient Greece and Rome',
    books: [1497, 13726, 8438, 2680, 1600, 1177, 45109, 6762, 56075, 57342],
  },
  {
    name: 'India',
    books: [
      2388, 3283, 2526, 2017, 72368, 6842, 40461, 6519, 16295, 23136, 12956, 7297, 35895, 40766,
      7377,
    ],
  },
  { name: 'More from Asia', books: [216, 3330, 59709, 58585, 769, 12096, 246] },
  {
    name: 'Europe and America',
    books: [
      9662, 1998, 4280, 59, 205, 4363, 3800, 1232, 34901, 4583, 46921, 10741, 3207, 11224, 3600,
      16643, 10615, 4705, 5116, 3420,
    ],
  },
];
