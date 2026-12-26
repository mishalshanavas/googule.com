import type { Profile } from './profile';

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
  'Maple Quill': {
    panel: {
      title: 'Maple Quill',
      subtitle: 'Miniature bookbinder · Fictional demo profile',
      description: 'Maple binds books small enough to fit in a matchbox and lends them from a library inside a tea tin.',
    },
    results: [
      { title: 'The Matchbox Library', displayUrl: 'matchbox-library.example', snippet: 'A tiny lending library with handmade books, miniature library cards, and a reading room the size of a postcard.', category: 'books' },
      { title: 'Binding a book the size of a stamp', displayUrl: 'field-notes.example/miniature-bookbinding', snippet: 'In a workshop video, Maple walks through folding pages, stitching a spine, and cutting a cover for a pocket-sized book.', category: 'videos', date: '2026-11-08' },
    ],
  },
};
