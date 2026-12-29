import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { turnstile, verifyToken, viewerKey } from '../apps/api/auth';
import { colorQuestion, colorTopic } from '../apps/api/color-question';
import { validateArgument } from '../apps/api/debate-ai';
import { photoCandidates } from '../apps/api/draft-photos';
import { pageExcerpt, portfolioLinks } from '../apps/api/portfolio-links';
import { draftInput, parseDraft } from '../apps/api/profile-draft';
import { profileKeys } from '../apps/api/profile-match';
import { MemoryStore } from '../apps/api/store';
import { profileInput, searchAliases } from '../apps/api/validation';
import { searchWeb } from '../apps/api/web-search';
import { PeopleAlsoAsk, RelatedSearches } from '../apps/web/components/results';
import { sourceExcerpt } from '../apps/web/components/source-excerpt';
import { formatSearchTags, searchTags, socialProfile, validDisplayUrl, validSearchPhrase } from '../packages/shared/profile';

const result = { title: 'River', displayUrl: 'river.org', snippet: 'Notebook' };
const panel = { title: 'River', description: 'Notebook' };

test('malformed stored credential digests fail closed without throwing', () => {
  assert.equal(verifyToken('a'.repeat(43), 'bad'), false);
});

test('hexadecimal IPv4-mapped IPv6 shares the IPv4 quota', () => {
  assert.equal(viewerKey('::ffff:c000:201', 'key'), viewerKey('192.0.2.1', 'key'));
});

test('scoped addresses return a verification error instead of a URL exception', () => {
  assert.throws(() => viewerKey('fe80::1%eth0', 'key'), { status: 403 });
});

test('malformed verification error lists produce a retryable service error', async () => {
  const check = turnstile('key', [], async () => Response.json({ success: false, 'error-codes': 'bad' }));
  await assert.rejects(check('token', '192.0.2.1', 'create'), { status: 503 });
});

test('leading whitespace cannot hide the reserved search prefix', () => {
  assert.equal(validSearchPhrase('  #internal'), false);
});

test('quoted keyword text round trips through tag serialization', () => {
  const tags = ['river "north" studio'];
  assert.deepEqual(searchTags(formatSearchTags(tags), 'other'), tags);
});

test('API keywords deduplicate equivalent phrases like the editor', () => {
  assert.deepEqual(searchAliases(['river stones', 'river stone'], 'studio'), ['river stones']);
});

test('Unicode line separators cannot split a single-line title', () => {
  assert.throws(() => profileInput({ results: [{ ...result, title: 'a\u2028b' }] }));
});

test('reject year zero which cannot be entered in the date field', () => {
  assert.throws(() => profileInput({ results: [{ ...result, date: '0000-01-01' }] }));
});

test('invalid falsy photo credits are not silently discarded', () => {
  assert.throws(() => profileInput({ results: [result], panel: { ...panel, photoCredit: false } }));
});

test('related searches must be usable search phrases', () => {
  assert.throws(() => profileInput({ results: [result], panel: { ...panel, relatedSearches: ['!!!'] } }));
});

for (const [issue, address] of Object.entries({
  'empty DNS labels': 'river..org', 'overlong DNS labels': 'r'.repeat(64) + '.org',
  'encoded hostname substitutions': '%72iver.org', 'empty explicit ports': 'river.org:',
  'port zero': 'river.org:0', 'invisible path controls': 'river.org/a\u200bb',
  'leading domain hyphens': '-river.org',
})) test('reject ' + issue, () => assert.equal(validDisplayUrl(address), false));

test('regional LinkedIn accounts are recognized as LinkedIn', () => {
  assert.equal(socialProfile('in.linkedin.com/in/river')?.network, 'LinkedIn');
});

test('repository pages do not stand in for GitHub profiles', () => {
  assert.equal(socialProfile('github.com/river/project'), undefined);
});

test('site navigation does not become a social account', () => {
  assert.equal(socialProfile('x.com/settings'), undefined);
});

test('Facebook numeric account pages need the account ID', () => {
  assert.equal(socialProfile('facebook.com/profile.php'), undefined);
  assert.ok(socialProfile('facebook.com/profile.php?id=42'));
});

test('a video watch page is not a YouTube channel', () => {
  assert.equal(socialProfile('youtube.com/watch?v=42'), undefined);
  assert.ok(socialProfile('youtube.com/@river'));
});

test('profile index keys do not split supplementary letters', () => {
  assert.ok(profileKeys('ab𐐀cd').every(key => !/\p{Cs}/u.test(key)));
});

test('questions and statements reserve the same color topic', () => {
  assert.equal(colorTopic('is the sky green?'), colorTopic('the sky is blue'));
});

test('color claims support indefinite articles', () => {
  assert.equal(colorQuestion('an orange is red', 'what color is an orange?'), 'open');
});

test('singular words ending in ss retain their spelling', () => {
  assert.equal(colorTopic('grass is green'), 'color:grass');
});

test('short subject-first color searches resolve locally', () => {
  assert.equal(colorQuestion('sky is blue', 'sky colour'), 'open');
});

test('typographic contractions work in color questions', () => {
  assert.equal(colorQuestion('sky is blue', 'what’s the color of the sky?'), 'open');
});

test('alternative color statements return the opposite relation', () => {
  assert.equal(colorQuestion('sky is blue', 'the sky is red'), 'opposite');
});

test('duplicate headlines cannot fill a debate page', () => {
  const story = { title: 'A headline', snippet: 'Example' };
  assert.equal(validateArgument({ opening: 'Hi', points: [], stories: [story, story] }).stories?.length, 1);
});

test('debate plain text restrictions apply to summaries and supporting points', () => {
  assert.throws(() => validateArgument({ opening: 'See https://river.org', points: [] }));
  assert.throws(() => validateArgument({ opening: 'Hi', points: ['www.river.org'] }));
});

const root = new URL('https://river.org/');
const candidates = (html: string) => photoCandidates(html, root);
test('hidden subtrees do not supply draft portraits', () => {
  assert.deepEqual(candidates('<div hidden><img src="/avatar.jpg"></div>'), []);
});

test('lazy portraits use the full image instead of a placeholder', () => {
  assert.deepEqual(candidates('<img alt="portrait" src="/pixel" data-src="/real">'), [root + 'real']);
});

test('image fragments do not consume both candidate slots', () => {
  assert.deepEqual(candidates('<img src="/avatar#1"><img src="/avatar#2"><meta property="og:image" content="/cover">'),
    [root + 'avatar', root + 'cover']);
});

test('unusable photo URLs cannot crowd out a valid preview', () => {
  assert.deepEqual(candidates('<img src="https://127.0.0.1/avatar"><img src="https://user@river.org/avatar"><meta property="og:image" content="/cover">'), [root + 'cover']);
});

test('case-sensitive portfolio paths remain distinct', () => {
  assert.equal(portfolioLinks([{ url: root, links: ['/work/Alpha'] }], [root + 'work/alpha']).length, 1);
});

test('X and Twitter aliases use only one linked source slot', () => {
  assert.equal(portfolioLinks([{ url: root, links: ['https://twitter.com/river', 'https://x.com/river'] }], []).length, 1);
});

test('regional social profile roots do not supply other people as sources', () => {
  assert.deepEqual(portfolioLinks([{ url: new URL('https://in.linkedin.com/in/river'), links: ['https://github.com/other'] }], []), []);
});

test('inline hidden text stays out of portfolio excerpts', () => {
  assert.doesNotMatch(pageExcerpt('<p>Working with river conservation groups.</p><p style="display:none">private</p>'), /private/);
});

test('page descriptions cannot mask a login screen title', () => {
  assert.equal(pageExcerpt('<title>Sign in</title><meta name="description" content="Learn about our great community today">'), '');
});

test('portfolio date metadata survives contact number filtering', () => {
  assert.match(pageExcerpt('Launched the first public version on 2025-03-25.'), /2025-03-25/);
});

test('imported names use the same whitespace as publication', () => {
  assert.equal(parseDraft({ name: 'River    Brook', results: [result] }).name, 'River Brook');
});

test('sentence punctuation does not break direct photo detection', () => {
  const input = draftInput('', 'A detailed biography of a river artist. https://river.org/photo.jpg.');
  assert.deepEqual(input.domains, []);
  assert.deepEqual(input.links, [root + 'photo.jpg']);
});

test('draft web search scopes contain distinct domains', () => {
  assert.deepEqual(draftInput('', 'https://river.org/a https://river.org/b').domains, ['river.org']);
});

test('draft input rejects links beyond the downloader limit', () => {
  assert.throws(() => draftInput('', root + 'a'.repeat(2048)));
});

test('excerpt truncation preserves valid UTF-16', () => {
  assert.doesNotMatch(sourceExcerpt('xx😀x', 3), /\p{Cs}/u);
});

test('generated related searches use the web query length limit', () => {
  assert.match(renderToStaticMarkup(createElement(RelatedSearches, { name: 'r'.repeat(80) })), /background/);
});

test('legacy invalid panel titles fall back to the searchable name', () => {
  assert.match(renderToStaticMarkup(createElement(RelatedSearches, { name: 'river', panel: { ...panel, title: '#reserved' } })), /q=river/);
});

test('related links deduplicate by normalized search destination', () => {
  const html = renderToStaticMarkup(createElement(RelatedSearches, { name: 'river', panel: { ...panel, relatedSearches: ['River', 'river'] } }));
  assert.equal(html.match(/href=/g)?.length, 1);
});

test('question sources link to the visible address in previews', () => {
  assert.match(renderToStaticMarkup(createElement(PeopleAlsoAsk, { results: [result] })), /href="https:\/\/river.org\/"/);
});

function provider(query: string, pages: object[], results: object[] = []) {
  return searchWeb(query, new MemoryStore(), async input => {
    const host = new URL(String(input)).hostname;
    return Response.json(host === 'api.tavily.com' ? { results } : { pages: host === 'en.wikipedia.org' ? pages : [] });
  });
}
const article = { key: 'River', title: 'River', excerpt: 'A flowing stream' };
const site = { title: 'Notes', url: root.href };

test('one malformed article key cannot discard other reference results', async () => {
  const links = await provider('broken key', [article, { key: '\ud800', title: 'broken' }], [site]);
  assert.ok(links.some(r => r.title === 'River'));
});

test('reference excerpts decode HTML without leaking markup', async () => {
  const links = await provider('markup', [{ ...article, excerpt: '<b>River</b> &#38; lake' }]);
  assert.equal(links[0].snippet, 'River & lake');
});

test('blank reference descriptions fall back to the excerpt', async () => {
  assert.equal((await provider('description', [{ ...article, description: '  ' }]))[0].snippet, article.excerpt);
});

test('dot segments cannot point a wiki result outside its article path', async () => {
  assert.equal((await provider('paths', [{ ...article, key: '..' }], [site])).length, 1);
});

test('exact reference ranking is case insensitive', async () => {
  assert.equal((await provider('RIVER', [article], [site]))[0].title, 'River');
});

test('fragment variants do not repeat the same document', async () => {
  assert.equal((await provider('anchors', [], [site, { title: 'Other', url: root + '#about' }])).length, 1);
});

test('distinct symbol-only titles are not deduplicated as empty strings', async () => {
  assert.equal((await provider('symbols', [], [{ ...site, title: '🌳' }, { title: '🌊', url: root + 'sea' }])).length, 2);
});

test('one malformed provider content object cannot break adjacent results', async () => {
  const links = await provider('content types', [article], [site, { ...site, content: { toString: null } }]);
  assert.ok(links.some(item => item.title === site.title));
});

test('backslashes cannot rewrite provider link destinations', async () => {
  assert.equal((await provider('slashes', [article], [{ ...site, url: 'https://river.org\\other' }])).length, 1);
});
