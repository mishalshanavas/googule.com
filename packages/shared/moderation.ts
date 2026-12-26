// Keep aliases lowercase. Version changes are tracked in git and the operator log.
export const BLOCKLIST_VERSION = '2026-12-26.1';

const aliases = [
  'barack obama', 'obama', 'michelle obama', 'joe biden', 'biden', 'donald trump', 'trump',
  'kamala harris', 'narendra modi', 'modi', 'rahul gandhi', 'vladimir putin', 'putin', 'xi jinping',
  'elon musk', 'musk', 'jeff bezos', 'mark zuckerberg', 'bill gates', 'steve jobs', 'tim cook',
  'taylor swift', 'beyoncé', 'lady gaga', 'rihanna', 'ariana grande', 'justin bieber', 'kanye west',
  'kim kardashian', 'oprah winfrey', 'dwayne johnson', 'the rock', 'shah rukh khan', 'srk',
  'virat kohli', 'lionel messi', 'messi', 'cristiano ronaldo', 'ronaldo', 'cr7', 'lebron james',
  'google', 'alphabet inc', 'youtube', 'gmail', 'microsoft', 'windows', 'openai', 'chatgpt',
  'facebook', 'instagram', 'whatsapp', 'meta platforms', 'amazon', 'aws', 'apple', 'iphone',
  'tesla', 'tiktok', 'twitter', 'netflix', 'wikipedia', 'disney', 'nike', 'adidas', 'coca cola',
];

const disallowed = [
  'porn', 'pornography', 'xxx', 'onlyfans', 'explicit sex', 'sex tape', 'rape', 'nudes',
  'nigger', 'nigga', 'faggot', 'kike', 'chink', 'spic', 'tranny', 'cunt', 'bitch',
];

function words(value: string) {
  return value.normalize('NFKD').toLowerCase().replace(/[\p{M}\p{Cf}]/gu, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

function matches(value: string, entries: string[]) {
  const normalized = words(value);
  const compact = normalized.replaceAll(' ', '');
  const spaced = ' ' + normalized + ' ';
  return entries.some((entry) => {
    const phrase = words(entry);
    const joined = phrase.replaceAll(' ', '');
    return spaced.includes(' ' + phrase + ' ') || compact === joined ||
      spaced.includes(' ' + [...joined].join(' ') + ' ');
  });
}

export function blockedName(name: string) {
  return matches(name, aliases) || matches(name, disallowed);
}

export function blockedText(value: string) {
  return matches(value, disallowed);
}
