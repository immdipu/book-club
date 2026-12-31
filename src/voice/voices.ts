import type { Speaker } from '../room/messages.ts';

type HumanVoice = { name: string; about: string; file: string };

/**
 * Voices of Phonon 31M. All of them use the same model, so one more is only a file of 256 KB. They are not recordings of
 * real people. `file` is the name in huggingface.co/gradium/phonon-voices, and public/voices has a sample of each.
 */
export const humanVoices: Record<Speaker, HumanVoice> = {
  // A model of its own, see chatterbox.ts. Where it cannot run, Sterling reads.
  chatterbox: {
    name: 'Chatterbox',
    about: 'Man who can laugh',
    file: '6MFfc37kq0sBjBjy',
  },
  woman: {
    name: 'Everly',
    about: 'American woman, calm',
    file: 'vjFyp2BcCyTlUmYb',
  },
  brooklyn: {
    name: 'Brooklyn',
    about: 'Young American woman, laughing',
    file: 'D6COLz20Hw7uh3UK',
  },
  sterling: {
    name: 'Sterling',
    about: 'American man, like an actor',
    file: '6MFfc37kq0sBjBjy',
  },
  miles: {
    name: 'Miles',
    about: 'Young American man, lively',
    file: 'd9XCyhjo4JhkHF1d',
  },
  man: {
    name: 'Spencer',
    about: 'British man, patient',
    file: 'JOW0vchyswkQUMDS',
  },
  bryony: {
    name: 'Bryony',
    about: 'British woman, warm',
    file: 'gfP44RlHwr2kEwk7',
  },
  hugh: {
    name: 'Hugh',
    about: 'British man, soft',
    file: 'YyKcxPG7iIgS3jsK',
  },
  story: {
    name: 'Master Aldric',
    about: 'Old wizard, slow and kind',
    file: 'gSgG5Tor0GPEnqzC',
  },
  godmother: {
    name: 'Fairy Godmother',
    about: 'Old woman, cosy',
    file: 'QXNr0SvkukLB4wPq',
  },
  pirate: {
    name: 'Captain Silas',
    about: 'Old pirate, deep and rough',
    file: 'xPDpsV3F592srkjA',
  },
  queen: {
    name: 'Snow Queen',
    about: 'Cold and elegant',
    file: 'NIWoEurJHMJjyUTe',
  },
  elf: {
    name: 'Fennick',
    about: 'Young elf, curious',
    file: 'cXoIXJ2llS8S0WOW',
  },
};
