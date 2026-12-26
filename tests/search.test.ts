import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { SearchBox } from '../apps/web/components/brand';
import { RelatedSearches, ResultCards } from '../apps/web/components/results';
import { demoProfiles } from '../packages/shared/demo-profiles';

test('the home search form submits only to Googule', () => {
  const html = renderToStaticMarkup(createElement(SearchBox, { home: true }));
  assert.match(html, /<form[^>]*action="\/search"/);
  assert.match(html, /name="q"/);
  assert.doesNotMatch(html, /formaction=|google\.com/i);
});

test('related searches for Maple Quill stay on Googule', () => {
  const profile = demoProfiles['Maple Quill'];
  const html = renderToStaticMarkup(createElement(RelatedSearches, { name: 'maple quill', panel: profile.panel }));
  const hrefs = [...html.matchAll(/href="([^"]+)"/g)].map((match) => match[1]);
  assert.ok(hrefs.includes('/search?q=maple+quill+background'));
  assert.ok(hrefs.every((href) => href.startsWith('/search?q=')));
});

test('result favicons use distinct local photos and stay consistent for the same site', () => {
  const [library, fieldNotes] = demoProfiles['Maple Quill'].results;
  const html = renderToStaticMarkup(createElement(ResultCards, {
    results: [library, fieldNotes, { ...library, displayUrl: 'https://www.matchbox-library.example/catalog' }],
  }));
  const icons = [...html.matchAll(/<img src="\/source-photos\/([\w-]+)\.webp"/g)].map((match) => match[1]);
  assert.deepEqual(icons, ['matchbox-library', 'field-notes', 'matchbox-library']);
  assert.match(html, /class="source-name">www\.matchbox-library\.example</);

  const fallback = renderToStaticMarkup(createElement(ResultCards, {
    results: [{ ...library, displayUrl: 'https://story.example/catalog' }],
  }));
  assert.match(fallback, /class="source-mark"[^>]*>ST<\/span>/);
});
