import { debateCommand, debatePath } from '../packages/shared/debate';
import { DebateOverview } from '../apps/web/components/debate';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import Home from '../apps/web/app/page';
import { creationMode } from '../apps/web/components/creation-methods';
import { SearchBox } from '../apps/web/components/brand';
import { RelatedSearches, ResultCards } from '../apps/web/components/results';
import { ProfileHighlights } from '../apps/web/components/profile-highlights';
import { SearchNavigation, searchView, selectResults } from '../apps/web/components/search-navigation';
import { SearchOverview } from '../apps/web/components/search-overview';
import { playfulResults } from '../packages/shared/profile-draft';
import { demoProfiles, sampleName, sampleSearch } from '../packages/shared/demo-profiles';
import { firstName, searchPath, searchSubmissionPath } from '../packages/shared/profile';

test('the home search form submits only to Googule', () => {
  const html = renderToStaticMarkup(createElement(SearchBox, { home: true }));
  assert.match(html, /<form[^>]*action="\/search"/);
  assert.match(html, /name="q"/);
  assert.doesNotMatch(html, /formaction=|google\.com/i);
});

test('debate commands and public share links have distinct formats', () => {
  assert.deepEqual(debateCommand(' SET:YES  Pineapple belongs on pizza '), { side: 'yes', topic: 'pineapple belongs on pizza' });
  assert.deepEqual(debateCommand('set:no a hot dog is a sandwich'), { side: 'no', topic: 'a hot dog is a sandwich' });
  assert.equal(debateCommand('set:maybe tea'), undefined);
  assert.equal(debatePath('sample-id'), '/search?debate=sample-id');
});

test('submitted searches add fixed decoration while share links stay clean', () => {
  const query = '  Maple & QUILL  ';
  const url = new URL(searchSubmissionPath(query), 'https://googule.com');
  assert.equal(url.pathname, '/search');
  assert.deepEqual([...url.searchParams].filter(([key]) => key !== 'ctx' && key !== 'render'), [
    ['q', 'maple & quill'], ['oq', 'Maple & QUILL'], ['view', 'all'],
    ['sort', 'default'], ['layout', 'results'], ['filters', 'none'],
  ]);
  const otherSearch = new URL(searchSubmissionPath('different name'), url.origin);
  assert.equal(url.searchParams.get('ctx'), 'vN7wQ2aL8mJ4cR0x');
  assert.equal(url.searchParams.get('ctx'), otherSearch.searchParams.get('ctx'));
  const decoration = url.searchParams.get('render') ?? '';
  assert.match(decoration, /^[a-z0-9]{300,}$/i);
  assert.equal(decoration, otherSearch.searchParams.get('render'));
  assert.equal(firstName(url.searchParams), 'maple & quill');
  assert.equal(searchPath(query), '/search?q=maple+%26+quill');
});

test('the results search field exposes voice input, image text, and AI Mode', () => {
  const html = renderToStaticMarkup(createElement(SearchBox, { initial: 'Maple Quill', onAsk: () => {}, askOpen: true }));
  assert.match(html, /type="button"[^>]*aria-label="Voice input"/);
  assert.match(html, /type="button"[^>]*aria-label="Read text from an image"/);
  assert.match(html, /aria-label="AI Mode" aria-expanded="true" aria-controls="profile-ask"/);
});

test('the Maple Quill example shares the gallery between the collage and lead feature', () => {
  const profile = demoProfiles[sampleName];
  const pictures = ['/portrait', '/fair', '/binding', '/library'];
  const html = renderToStaticMarkup(createElement(ProfileHighlights, { profile, pictures, label: sampleName }));
  assert.match(html, /class="photo-mosaic" data-count="3"/);
  assert.match(html, /class="featured-image" src="\/library"/);
  assert.equal((html.match(/aria-label="Show photo /g) ?? []).length, 3);
  const stories = selectResults(profile.results, 'news', false);
  assert.equal(stories.length, 4);
  const news = renderToStaticMarkup(createElement(ResultCards, { results: stories, pictures, compact: true }));
  assert.equal((news.match(/class="result-thumbnail"/g) ?? []).length, 4);
  assert.doesNotMatch(news, /result-snippet/);
});

test('example navigation keeps the template separate from a published profile', () => {
  const html = renderToStaticMarkup(createElement(SearchNavigation, {
    name: sampleName, basePath: sampleSearch, view: 'news', newest: true,
  }));
  assert.match(html, /template=maple-quill&amp;view=news&amp;sort=newest/);
  assert.doesNotMatch(html, /profile=1/);
});

test('related searches for Maple Quill stay on Googule', () => {
  const profile = demoProfiles['Maple Quill'];
  const html = renderToStaticMarkup(createElement(RelatedSearches, { name: 'maple quill', panel: profile.panel }));
  const hrefs = [...html.matchAll(/href="([^"]+)"/g)].map((match) => match[1]);
  assert.ok(hrefs.includes('/search?q=maple+quill+background'));
  assert.ok(hrefs.every((href) => href.startsWith('/search?q=')));
});

test('the public debate overview keeps the side and expiry behind Show more', () => {
  const html = renderToStaticMarkup(createElement(DebateOverview, {
    debate: { id: 'test', topic: 'pineapple belongs on pizza', side: 'no',
      opening: 'Keep pizza savory.', points: ['Roasted peppers carry a savory flavor.'], expiresAt: 1_800_086_400_000 },
    onEnd: () => {},
  }));
  for (const label of ['AI Overview', 'Read aloud', 'Quick breakdown', 'Show more', 'Keep pizza savory.', 'Roasted peppers carry a savory flavor.', 'People also ask', '<details', 'Copy summary']) {
    assert.ok(html.includes(label));
  }
  assert.match(html, /aria-expanded="false"/);
  assert.doesNotMatch(html, /Against|<time|· Ends/);
  assert.doesNotMatch(html, /End debate|Debate mode|Fictional sources|AI-generated examples/);
  const overview = renderToStaticMarkup(createElement(SearchOverview, {
    name: 'maple quill', profile: demoProfiles['Maple Quill'], pictures: [], onAsk: () => {},
  }));
  assert.match(overview, /Profile overview/);
  assert.match(overview, /Key facts/);
  assert.match(overview, /Profile sources/);
  assert.match(overview, /AI Mode/);
});

test('result favicons use distinct local marks and stay consistent for the same site', () => {
  const [library, fieldNotes] = demoProfiles['Maple Quill'].results;
  const html = renderToStaticMarkup(createElement(ResultCards, {
    results: [library, fieldNotes, { ...library, displayUrl: 'https://www.matchbox-library.example/catalog' }],
  }));
  const icons = [...html.matchAll(/<img src="\/source-favicons\/([\w-]+)\.png"/g)].map((match) => match[1]);
  assert.deepEqual(icons, ['matchbox-library', 'field-notes', 'matchbox-library']);
  assert.match(html, /class="source-name">Matchbox Library</);
  assert.match(html, /class="display-url">www\.matchbox-library\.example › catalog</);

  const fallback = renderToStaticMarkup(createElement(ResultCards, {
    results: [{ ...library, displayUrl: 'https://story.example/catalog' }],
  }));
  assert.match(fallback, /class="source-mark"[^>]*>ST<\/span>/);
});

test('search sections link to local views with the active section and sort order', () => {
  const html = renderToStaticMarkup(createElement(SearchNavigation, { name: 'Maple Quill', view: 'videos', newest: true }));
  for (const label of ['All', 'Images', 'Shopping', 'Videos', 'Maps', 'Short videos', 'More', 'Tools']) {
    assert.match(html, new RegExp('>' + label + '<'));
  }
  assert.match(html, /href="\/search\?q=maple\+quill&amp;profile=1&amp;view=videos&amp;sort=newest" aria-current="page"/);
  assert.equal(searchView(new URLSearchParams('tbm=isch')), 'images');
  assert.equal(searchView(new URLSearchParams('view=unknown')), 'all');
});

test('section filters keep general results in All and Tools sorts dated results first', () => {
  const [library, workshop] = demoProfiles['Maple Quill'].results;
  const general = { title: 'About Maple', displayUrl: 'matchbox-library.example/about', snippet: 'A general result.' };
  const published = [general, library, workshop];
  assert.deepEqual(selectResults(published, 'videos', false), [workshop]);
  assert.deepEqual(selectResults(published, 'maps', false), []);
  assert.deepEqual(selectResults(published, 'all', true), [workshop, general, library]);
  assert.deepEqual(published, [general, library, workshop]);
});

test('commands allow spaces around the colon and preserve the selected side', () => {
  assert.deepEqual(debateCommand(' SET : Yes   Pineapples are spicy '), { side: 'yes', topic: 'pineapples are spicy' });
  assert.deepEqual(debateCommand('set: no pineapple'), { side: 'no', topic: 'pineapple' });
  assert.equal(debateCommand('set : pineapples are spicy'), undefined);
});

test('result menus distinguish fictional addresses from web links and dates use UTC', () => {
  const result = { title: 'Workshop', displayUrl: 'paper-studio.example/work', snippet: 'Bookbinding', date: '2026-11-08' };
  const html = renderToStaticMarkup(createElement(ResultCards, {
    results: [result, { ...result, url: 'https://paper-studio.example/work', date: 'invalid' }],
  }));
  assert.match(html, /About this result from paper-studio.example/);
  assert.match(html, /The displayed address is illustrative/);
  assert.match(html, /This web result links to paper-studio.example/);
  assert.match(html, /<time dateTime="2026-11-08">Nov 8, 2026<\/time>/i);
  assert.doesNotMatch(html, /Invalid Date/);
});

test('regional LinkedIn and GitHub search results display recognizable source names', () => {
  const results = ['in.linkedin.com/in/mishalshanavas', 'github.com/mishalshanavas'].map(displayUrl =>
    ({ displayUrl, url: 'https://' + displayUrl, title: 'Mishal Shanavas', snippet: 'Profile' }));
  const html = renderToStaticMarkup(createElement(ResultCards, { results }));
  assert.match(html, /class="source-name">LinkedIn</);
  assert.match(html, /class="source-name">GitHub</);
});

test('profile results use local icons for known sites without fetching user-entered domains', () => {
  const results = ['www.mishalshanavas.in/', 'github.com/mishalshanavas', 'in.linkedin.com/in/mishalshanavas', 'aur.archlinux.org/packages/networkmanager-git', 'sahrdaya.ac.in/authors', 'other.example/page'].map(displayUrl =>
    ({ displayUrl, title: 'Example', snippet: 'Sample' }));
  const html = renderToStaticMarkup(createElement(ResultCards, { results }));
  for (const file of ['mishalshanavas.ico', 'github.ico', 'linkedin.ico', 'archlinux.png', 'sahrdaya.ico']) {
    assert.ok(html.includes('src="/source-favicons/' + file + '"'));
  }
  assert.doesNotMatch(html, /src="https?:/);
});

test('playful results identify the joke without showing a fake source address', () => {
  const results = playfulResults('Mishal Shanavas').map(item => item.result);
  const html = renderToStaticMarkup(createElement(ResultCards, { results }));
  assert.match(html, /Playful result/);
  assert.doesNotMatch(html, /playground\.example/);
});

test('the homepage links to every creation method and keeps the accent on the u', () => {
  const html = renderToStaticMarkup(createElement(Home));
  assert.match(html, /class="brand-accent">u<\/span>/);
  for (const mode of ['ai', 'manual', 'import']) {
    assert.ok(html.includes('href="/create?mode=' + mode + '"'));
    assert.equal(creationMode(mode), mode);
  }
  assert.doesNotMatch(html, /Your agent|mode=agent/i);
  assert.equal(creationMode('agent'), 'ai');
  assert.equal(creationMode(null), 'ai');
  assert.equal(creationMode('unknown'), 'ai');
});

test('existing profile addresses open from both title and source without remote icon requests', () => {
  const result = { title: 'My project', displayUrl: 'arxhr007.github.io/projects?q=work#first', snippet: 'Details' };
  const html = renderToStaticMarkup(createElement(ResultCards, { results: [result] }));
  const link = 'href="https://arxhr007.github.io/projects?q=work#first" target="_blank" rel="noopener noreferrer"';
  assert.ok(html.includes('class="source-link" ' + link));
  assert.ok(html.includes('class="result-title"><a ' + link + '>My project</a>'));
  assert.doesNotMatch(html, /src="https?:/);
  for (const displayUrl of ['playground.example/joke', 'javascript:alert(1)', 'https://user@host.org', 'private.local']) {
    assert.doesNotMatch(renderToStaticMarkup(createElement(ResultCards, { results: [{ ...result, displayUrl }] })), /href=/);
  }
});

test('unfeatured profiles use the fourth gallery image for the automatic highlight without changing results', () => {
  const result = { title: 'Project', displayUrl: 'work.example/project', snippet: 'Project summary' };
  const profile = { results: [{ ...result, title: 'Home' }, result] };
  const pictures = ['/portrait', '/second', '/third', '/fourth'];
  const html = renderToStaticMarkup(createElement(ProfileHighlights, { profile, pictures, label: 'Test profile' }));
  assert.match(html, /class="photo-mosaic" data-count="3"/);
  assert.match(html, /class="featured-image" src="\/fourth"/);
  assert.match(html, /class="more-photos">\+1/);
  assert.equal('thumbnail' in result, false);
});

test('a selected highlight thumbnail takes priority over automatic layout', () => {
  const result = { title: 'Project', displayUrl: 'work.example/project', snippet: 'Project summary' };
  const profile = { results: [result, { ...result, thumbnail: 1 }] };
  const pictures = ['/portrait', '/second', '/third', '/fourth'];
  const html = renderToStaticMarkup(createElement(ProfileHighlights, { profile, pictures, label: 'Test profile' }));
  assert.match(html, /class="photo-mosaic" data-count="4"/);
  assert.match(html, /class="featured-image" src="\/second"/);
});

test('profile stories have their own filter and show a readable source for bio-only cards', () => {
  const story = { title: 'Saturday repair bench', snippet: 'Children patch their own tires.',
    displayUrl: 'profile.example', category: 'stories' as const, featured: true };
  const article = { title: 'Local workshop opens', snippet: 'New workshop.',
    displayUrl: 'paper.example/article', category: 'news' as const };
  const results = [article, story];
  assert.equal(searchView(new URLSearchParams('view=stories')), 'stories');
  assert.deepEqual(selectResults(results, 'stories', false), [story]);
  assert.deepEqual(selectResults(results, 'news', false), [article]);
  const highlights = renderToStaticMarkup(createElement(ProfileHighlights, { profile: { results }, pictures: [], label: 'River' }));
  const cards = renderToStaticMarkup(createElement(ResultCards, { results: [story] }));
  for (const html of [highlights, cards]) {
    assert.match(html, /Profile notes/);
    assert.match(html, /Saturday repair bench/);
    assert.doesNotMatch(html, /profile\.example/);
  }
});
