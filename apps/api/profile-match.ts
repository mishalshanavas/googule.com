import { phraseKey, type Profile } from '../../packages/shared/profile';
import { blockedName } from '../../packages/shared/moderation';
import type { Store } from './store';

const filler = new Set(('who what where when why how is are was were does do did can could would you please tell me about ' +
  'show find search for of on in the a an to as by from it his her their count qualify considered really actually ' +
  'information info details everything know known all more profile biography bio background wikipedia wiki').split(' '));

function words(text: string) {
  const clean = text.toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '')
    .replace(/[’']s\b/gu, '').replace(/n[’']t\b/gu, ' not');
  return (phraseKey(clean).match(/[\p{L}\p{N}]+/gu) ?? []).filter(word => !filler.has(word));
}

// Non-exclusive buckets only discover candidates. A shared prefix never reserves a name.
export function profileKeys(name: string) {
  const tokens = words(name);
  const keys = new Set<string>();
  for (const token of [...tokens, tokens.join('')]) {
    if (token.length < 3) continue;
    const letters = Array.from(token);
    keys.add('#word:start:' + letters.slice(0, 3).join(''));
    keys.add('#word:end:' + letters.slice(-3).join(''));
  }
  return [...keys];
}

function similar(a: string, b: string) {
  if (a === b) return true;
  if (Math.min(a.length, b.length) < 4 || Math.abs(a.length - b.length) > 1 ||
      /\p{N}/u.test(a + b)) return false;
  let i = 0;
  while (a[i] === b[i]) i++;
  if (a.length !== b.length) return a.length > b.length
    ? a.slice(i + 1) === b.slice(i) : a.slice(i) === b.slice(i + 1);
  return a.slice(i + 1) === b.slice(i + 1) ||
    (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2));
}

function matchName(name: string, query: string[]) {
  const subject = words(name);
  if (!subject.length || subject.includes('not') !== query.includes('not')) return;
  if (subject.join('') === query.join('')) return { score: 100, extras: [] };
  const remaining = [...query];
  let exact = 0;
  const missing = [];
  for (const word of subject) {
    const i = remaining.indexOf(word);
    if (i < 0) missing.push(word);
    else { remaining.splice(i, 1); exact++; }
  }
  let typos = 0;
  for (const word of missing) {
    const i = remaining.findIndex(candidate => similar(word, candidate));
    if (i >= 0) { remaining.splice(i, 1); typos++; }
  }
  if (!exact && (typos !== subject.length || subject.join('').length < 6)) return;
  const partial = exact + typos !== subject.length;
  // A first name alone is ambiguous. Allow a shorter name with corroborating details.
  if (partial && (subject.some(word => /\p{N}/u.test(word)) || subject.length !== 2 || !exact || !remaining.length)) return;
  return { score: 100 - (partial ? 35 : 0) - typos * 8 - remaining.length * 3, extras: remaining, partial };
}

function supports(profile: Profile, extras: string[]) {
  if (!extras.length) return true;
  const panel = profile.panel;
  const details = new Set(words([panel?.title, panel?.subtitle, panel?.description,
    ...(panel?.hiddenSections?.includes('questions') ? [] : panel?.questions ?? []).flatMap(item => [item.question, item.answer]),
    ...(panel?.facts ?? []).flatMap(fact => [fact.label, fact.value]),
    ...profile.results.flatMap(result => [result.title, result.snippet])].join(' ')));
  return extras.every(word => details.has(word));
}

export async function discoverProfile(store: Store, query: string) {
  const tokens = words(query);
  if (!tokens.length || tokens.length > 16) return;
  const names = await store.profileCandidates(profileKeys(query).slice(0, 12));
  // Also resolve conversational wrappers around names saved before the index existed.
  const plain = tokens.join(' ');
  if (plain !== query && plain.length <= 80) names.add(plain);
  const ranked = [...names].flatMap(name => {
    const match = matchName(name, tokens);
    return match && !blockedName(name) ? [{ name, ...match }] : [];
  }).sort((a, b) => b.score - a.score);
  const candidates = await Promise.all(ranked.slice(0, 8).map(async candidate => {
    let row = await store.lookup(candidate.name);
    let owner = candidate.name;
    // Both renamed profiles and saved keywords point to the original storage key.
    if (row?.phraseOwner && !row.hidden && !row.entry) {
      owner = row.phraseOwner;
      row = await store.lookup(owner);
      if (!row?.entry || row.hidden || blockedName(owner)) return;
      // Only accept keywords that match the whole stripped query and are still
      // registered on the owner. Never treat a partial first name as an alias.
      const keyword = candidate.name === plain && row.entry.aliases?.some(alias => phraseKey(alias) === plain);
      if (!keyword && row.entry.searchName?.toLowerCase() !== candidate.name) return;
    }
    if (!row?.entry || row.hidden) return;
    const profile = row.entry.profile;
    if (candidate.partial) {
      const identity = words(candidate.name).join(' ');
      const titles = [profile.panel?.title ?? '', ...profile.results.map(result => result.title)];
      if (!titles.some(title => (' ' + words(title).join(' ') + ' ').includes(' ' + identity + ' '))) return;
    }
    if (supports(profile, candidate.extras)) return { name: owner, row, score: candidate.score };
  }));
  const matches = candidates.filter(candidate => candidate !== undefined);
  const best = matches[0];
  if (!best || matches.some(match => match.name !== best.name && match.score === best.score) ||
      (ranked[8] && ranked[8].score >= best.score)) return;
  return { name: best.name, row: best.row };
}
