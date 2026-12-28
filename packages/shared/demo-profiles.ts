import type { Profile } from './profile';

export const sampleName = 'Maple Quill';
export const sampleSearch = '/search?template=maple-quill';
export const sampleEditor = '/create?template=maple-quill';

export const demoProfiles: Record<string, Profile> = {
  'Nova Rook': {
    panel: {
      title: 'Nova Rook',
      subtitle: 'Cloud cartographer · Fictional demo profile',
      description: 'Nova maps imaginary weather and sends postcards from clouds that look like islands.',
      facts: [{ label: 'Current project', value: 'The Atlas of Passing Clouds' }],
    },
    results: [
      { title: 'The Atlas of Passing Clouds', displayUrl: 'cloud-atlas.example', snippet: 'An illustrated guide to places that only exist until the wind changes.' },
      { title: 'A conversation with Nova Rook', displayUrl: 'field-notes.example/novarook', snippet: 'In a one-minute clip, Nova explains how to pack for a day of mapping the sky.', category: 'short-videos' },
      { title: 'Postcards from the upper air', displayUrl: 'cloud-atlas.example/postcards', snippet: 'A collection of brief dispatches from imaginary weather stations.', category: 'news', date: '2026-10-15' },
    ],
  },
  'Juno Fern': {
    panel: {
      title: 'Juno Fern',
      subtitle: 'Miniature gardener · Fictional demo profile',
      description: 'Juno grows miniature gardens in chipped teacups and writes field guides for their very small visitors.',
      facts: [{ label: 'Workshop', value: 'The Teacup Greenhouse' }],
    },
    results: [
      { title: 'Inside the Teacup Greenhouse', displayUrl: 'teacup-greenhouse.example', snippet: 'A tour of Juno’s miniature moss gardens and how they came to fit on one windowsill.' },
      { title: 'A field guide to tiny gardens', displayUrl: 'field-notes.example/tiny-gardens', snippet: 'Tips for picking a container, planting moss, and finding a spot with the right light.' },
      { title: 'Teacup garden starter kit', displayUrl: 'teacup-greenhouse.example/starter-kit', snippet: 'A fictional listing for a kit with a teacup, moss, and a printed care guide.', category: 'shopping' },
    ],
  },
  'Orbit Finch': {
    panel: {
      title: 'Orbit Finch',
      subtitle: 'Repair club organizer · Fictional demo profile',
      description: 'Orbit runs a monthly repair club for wind-up toys, kitchen timers, and anything else that still has a little tick left in it.',
    },
    results: [
      { title: 'The Second Wind Repair Club', displayUrl: 'second-wind.example', snippet: 'A community repair table for spring-driven gadgets and the people who miss using them.' },
      { title: 'How a wind-up toy walks', displayUrl: 'second-wind.example/workbench', snippet: 'An illustrated tour of the gears and springs inside a mechanical toy.' },
      { title: 'Find the Second Wind workshop', displayUrl: 'second-wind.example/workshop-map', snippet: 'Workshop location notes for the fictional repair club’s monthly meetup.', category: 'maps' },
    ],
  },
  [sampleName]: {
    panel: {
      title: sampleName,
      subtitle: 'Miniature book artist · Fictional profile',
      description: 'Maple Quill is a bookbinder and illustrator in Portland, Oregon. She started the Matchbox Library with a dozen stories sewn from paper offcuts. Today she carries the entire collection to book fairs in a green tea tin.',
      source: 'Field Notes · Book artists',
      photoCredit: 'Matchbox Library',
      relatedSearches: ['Maple Quill background', 'Matchbox Library', 'Miniature bookbinding', 'Portland book fairs'],
      facts: [
        { label: 'Based in', value: 'Portland' },
        { label: 'Collection', value: '48 books' },
        { label: 'Occupation', value: 'Bookbinder and illustrator' },
        { label: 'Known for', value: 'The Matchbox Library' },
        { label: 'First edition', value: 'A Pocketful of Rain (2018)' },
        { label: 'Materials', value: 'Linen thread, book cloth and handmade paper' },
      ],
      questions: [
        { question: 'How small are Maple Quill’s books?', answer: 'Most measure about 3 by 4 centimetres. A matchbox holds one book, a paper sleeve and a tiny library card.' },
        { question: 'Can you borrow a book from the Matchbox Library?', answer: 'Yes. At a book fair, Maple lends out one book at a time. Readers return it to the tea tin before they leave.' },
        { question: 'How does Maple bind the pages?', answer: 'She folds the sheets into small groups, pierces the folds with an awl and stitches them together with waxed linen thread.' },
        { question: 'What was Maple Quill’s first book?', answer: 'A Pocketful of Rain is a collection of twelve drawings of rainy streets. Maple bound the first copy in 2018.' },
      ],
    },
    results: [
      { title: 'Maple Quill and the Matchbox Library', displayUrl: 'matchbox-library.example', thumbnail: 0,
        snippet: 'Meet Maple Quill, browse the miniature books in her travelling library and find the next stop on her book fair tour.', category: 'books' },
      { title: 'Inside the tea tin', displayUrl: 'field-notes.example/miniature-bookbinding', thumbnail: 3,
        snippet: 'Maple opens a tin of 48 handbound books.', category: 'videos', date: '2026-11-08', featured: true },
      { title: 'The Matchbox Library', displayUrl: 'matchbox-library.example/catalogue', featured: true,
        snippet: 'Browse the full collection of illustrated pocket stories.', category: 'books' },
      { title: 'Maple Quill brings her travelling library to the winter book fair', displayUrl: 'field-notes.example/winter-fair',
        snippet: 'Visitors traded stories at a reading table small enough for two.', category: 'news', date: '2026-12-21', thumbnail: 1 },
      { title: 'A collection of 48 books fits inside one tea tin', displayUrl: 'cloud-atlas.example/books/tea-tin',
        snippet: 'A look at the collection that began with paper scraps.', category: 'news', date: '2026-12-17', thumbnail: 3 },
      { title: 'Book repair club hosts a workshop on miniature bindings', displayUrl: 'second-wind.example/events/miniatures',
        snippet: 'Maple led a class in hand-sewing a book spine.', category: 'news', date: '2026-12-12', thumbnail: 2 },
      { title: 'Meet the artist behind A Pocketful of Rain', displayUrl: 'matchbox-library.example/journal/first-edition',
        snippet: 'Maple revisits the twelve drawings that started her library.', category: 'news', date: '2026-12-02', thumbnail: 0 },
      { title: 'How to stitch a miniature book', displayUrl: 'field-notes.example/workshops/linen-stitch', thumbnail: 2,
        snippet: 'Follow Maple’s hands as she folds paper, waxes the thread and stitches a tiny blue book at her workbench.', category: 'short-videos' },
      { title: 'Book fairs and reading tables', displayUrl: 'matchbox-library.example/tour', thumbnail: 1,
        snippet: 'Find the next reading table in Portland and learn how to borrow a miniature book for the afternoon.', category: 'maps' },
    ],
  },
};
