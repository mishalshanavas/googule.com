import assert from 'node:assert/strict';
import { test } from 'node:test';
import { draftSources } from '../apps/api/draft-photos';
import { portfolioLinks } from '../apps/api/portfolio-links';
import { draftInput, generateDraft } from '../apps/api/profile-draft';

const root = 'https://portfolio.example/';
const github = 'https://github.com/river';
const about = root + 'about';
const html = (url: URL, text: string) => ({ url, body: Buffer.from(text), type: 'text/html' });

test('draft sources share one portfolio read and follow at most two useful links across all roots', async () => {
  const reads: string[] = [];
  const { linkedPages, photos } = await draftSources([root, root + 'bio'], async (url, signal, _, linked) => {
    reads.push(url.href);
    if (!linked) return html(url, `<a href="/about?utm_ref=abc#bio">About</a>
      <a href="${github}?utm=source">Profile</a><a href="${github}/">Duplicate</a>
      <a href="/work">More</a><a href="https://www.linkedin.com/in/river">Work profile</a>`);
    assert.ok(!signal.aborted);
    return html(url, `<header><nav>Navigation</nav></header><main>River builds simulators for flight schools.
      <script>ignored()</script><a href="/projects/next">Next project</a>
      <p hidden>hidden details</p><p>river@example.org +1 212 555 0123</p>${'x'.repeat(2000)}</main>`);
  });
  assert.deepEqual(reads, [root, root + 'bio', github, about]);
  assert.deepEqual(linkedPages.map(item => item.url), [github, about]);
  for (const { excerpt } of linkedPages) {
    assert.match(excerpt, /flight schools/);
    assert.doesNotMatch(excerpt, /ignored|Navigation|hidden details|river@|555/);
    assert.equal(excerpt.length, 1200);
  }
  assert.deepEqual(await photos, []);
});

test('portfolio discovery skips unrelated, private, duplicate, login and share destinations', () => {
  const pages = [{ url: new URL(root), links: ['http://github.com/user', 'https://github.com/login',
    'https://bad.example/projects', 'https://127.0.0.1/about', 'https://user:pw@github.com/user',
    'https://github.com:444/user', 'https://github.com/river/repo', 'https://x.com/intent/tweet',
    'https://github.com.evil.example/river', '/contact', '/about/', '#top', 'mailto:user@example.com',
    'https://www.linkedin.com/in/river/?ref=profile', 'https://x.com/river'] }];
  assert.deepEqual(portfolioLinks(pages, [root, about]).map(url => url.href),
    ['https://www.linkedin.com/in/river/', 'https://x.com/river']);
  assert.deepEqual(portfolioLinks([{ url: new URL(github), links: ['/someone', 'https://x.com/unrelated'] }], [github]), []);
});

test('a slow root or unavailable linked page does not block other sources or trigger more crawling', async () => {
  const seen: string[] = [];
  const { linkedPages, photos } = await draftSources([root, root + 'slow'], async (url) => {
    seen.push(url.href);
    if (url.pathname === '/slow') await new Promise(resolve => setTimeout(resolve, 1700));
    if (url.href === github) throw new Error('offline');
    if (url.href === root) return html(url, `<a href="${github}"></a><a href="/about"></a>
      <a rel="nofollow" href="/projects"></a><a href="/blog"></a>`);
    return html(url, 'Public work by the author of this portfolio.');
  });
  assert.deepEqual(linkedPages.map(item => item.url), [about]);
  assert.equal(seen.length, 4);
  await photos;
});

test('AI receives linked excerpts without expanding web search permissions or returning excerpts to the editor', async () => {
  const previous = process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY = 'test-key';
  try {
    const linkedPages = [{ url: github, excerpt: 'River builds flight simulators for local schools.' }];
    const result = {
      name: 'River',
      panel: {
        title: 'River', description: 'River builds simulators.', source: 'Portfolio',
        questions: [{ question: 'What does River build?', answer: 'Flight simulators.' }],
        relatedSearches: ['River simulator projects'],
        socialLinks: ['github.com/river', 'github.com/river', 'portfolio.example'],
      },
      results: [
        { title: 'River', snippet: 'Flight simulators', displayUrl: 'github.com/river' },
        { title: 'Simulator launch', snippet: 'First flight', displayUrl: 'portfolio.example/launch',
          category: 'news', date: '2026-10-04', featured: true },
      ],
    };
    let body: any;
    const draft = await generateDraft(draftInput('River', root), async (_url, options) => {
      body = JSON.parse(String(options?.body));
      return Response.json({ status: 'completed', output: [{ type: 'web_search_call', status: 'completed' },
        { type: 'message', content: [{ text: JSON.stringify(result) }] }] });
    }, async () => ({ linkedPages, photos: Promise.resolve([]) }));
    assert.deepEqual(JSON.parse(body.input).linkedPages, linkedPages);
    assert.deepEqual(body.tools[0].filters.allowed_domains, ['portfolio.example']);
    assert.equal(body.max_tool_calls, 3);
    assert.deepEqual(draft.linkedSources, [github]);
    assert.deepEqual(draft.panel?.questions, result.panel.questions);
    assert.deepEqual(draft.panel?.socialLinks, ['github.com/river']);
    assert.deepEqual(draft.panel?.relatedSearches, result.panel.relatedSearches);
    assert.equal(draft.panel?.source, 'Portfolio');
    assert.deepEqual(draft.results[1], result.results[1]);
    const schema = body.text.format.schema.properties;
    assert.ok(schema.panel.required.includes('questions'));
    assert.ok(schema.results.items.required.includes('featured'));
    assert.ok(!JSON.stringify(draft).includes('local schools'));
  } finally {
    if (previous === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = previous;
  }
});
