import { ArrowRight, ChevronDown, Globe, Search } from 'lucide-react';
import { useState } from 'react';
import { MAX_NAME_LENGTH, searchPath, type Panel, type PanelFact, type Profile, type Result } from '../../../packages/shared/profile';

const demoSources = new Map([
  ['cloud-atlas.example', { name: 'Cloud Atlas', favicon: '/source-favicons/cloud-atlas.png' }],
  ['field-notes.example', { name: 'Field Notes', favicon: '/source-favicons/field-notes.png' }],
  ['teacup-greenhouse.example', { name: 'Teacup Greenhouse', favicon: '/source-favicons/teacup-greenhouse.png' }],
  ['second-wind.example', { name: 'Second Wind Repair Club', favicon: '/source-favicons/second-wind.png' }],
  ['matchbox-library.example', { name: 'Matchbox Library', favicon: '/source-favicons/matchbox-library.png' }],
]);

function ResultSource({ displayUrl, favicon }: { displayUrl: string; favicon?: string }) {
  const [failedIcon, setFailedIcon] = useState<string>();
  const parts = displayUrl.trim().replace(/^https?:\/\//i, '').split(/[/?#]/);
  const site = parts[0].toLowerCase().replace(/^www\./, '').replace(/:\d+$/, '').replace(/\.$/, '');
  const source = demoSources.get(site);
  const icon = source?.favicon ?? favicon;
  const hue = Array.from(site).reduce((value, letter) => (value * 31 + (letter.codePointAt(0) ?? 0)) % 360, 0);
  const monogram = Array.from(site.split('.')[0].replace(/[^\p{L}\p{N}]/gu, '').toUpperCase()).slice(0, 2).join('');

  return <div className="result-source">
    <span className="source-mark" aria-hidden="true"
      style={source ? undefined : { backgroundColor: `hsl(${hue} 38% 93%)`, color: `hsl(${hue} 40% 27%)` }}>
      {icon && failedIcon !== icon
        ? <img src={icon} alt="" width={28} height={28} referrerPolicy="no-referrer" onError={() => setFailedIcon(icon)} />
        : monogram || <Globe size={14} />}
    </span>
    <span className="source-text">
      <span className="source-name">{source?.name ?? parts[0]}</span>
      <span className="display-url">{parts.filter(Boolean).join(' › ')}</span>
    </span>
  </div>;
}

export function ResultCards({ results, start = 0 }: { results: Result[]; start?: number }) {
  return <ol className="result-list" start={start + 1}>
    {results.map((result, index) => <li className="result-card" key={start + index}>
      <ResultSource displayUrl={result.displayUrl} favicon={result.favicon} />
      <h3 className="result-title">{result.url
        ? <a href={result.url} target="_blank" rel="noopener noreferrer">{result.title}</a>
        : <span>{result.title}</span>}</h3>
      <p className="result-snippet">{result.date && <><time dateTime={result.date}>{result.date}</time> — </>}{result.snippet}</p>
    </li>)}
  </ol>;
}

export function ImageGrid({ images }: { images: { title: string; url: string; thumb: string }[] }) {
  if (!images.length) return <p className="result-stats">No images for this name.</p>;
  return <div className="image-grid">
    {images.map((image) => <a className="image-card" key={image.thumb} href={image.url} target="_blank" rel="noopener noreferrer">
      <img src={image.thumb} alt={image.title} loading="lazy" referrerPolicy="no-referrer" />
      <span>{image.title}</span>
    </a>)}
  </div>;
}

export function KnowledgePanel({ panel, photo, photoLabel, inSearch = false }: {
  panel?: Profile['panel']; photo?: string; photoLabel?: string; inSearch?: boolean;
}) {
  if (!panel && !photo) return null;
  const picture = photo && <img src={photo} alt={photoLabel ?? 'Profile photo'} />;
  return <aside className={inSearch ? 'knowledge knowledge-search' : 'knowledge'} aria-label="Knowledge panel">
    {(!inSearch || !panel) && picture}
    {panel && <div className="knowledge-copy">
      <h2>{panel.title}</h2>
      {panel.subtitle && <p className="subtle">{panel.subtitle}</p>}
      {inSearch && picture}
      <p>{panel.description}</p>
      {panel.source && <p className="knowledge-source">{panel.source}</p>}
      {!!panel.facts?.length && <dl className="knowledge-facts">
        {panel.facts.map((fact) => <div key={fact.label}>
          <dt>{fact.label}</dt>
          <dd>{fact.value}</dd>
        </div>)}
      </dl>}
    </div>}
  </aside>;
}

function factQuestion(title: string, fact: PanelFact) {
  switch (fact.label) {
    case 'Born': return 'When was ' + title + ' born?';
    case 'Died': return 'When did ' + title + ' die?';
    case 'Occupation': return 'What work is ' + title + ' known for?';
    case 'Awards': return 'What awards has ' + title + ' received?';
    case 'Educated at': return 'Where did ' + title + ' study?';
    default: return 'What is listed under “' + fact.label + '”?';
  }
}

export function PeopleAlsoAsk({ panel, results }: { panel?: Panel; results: Result[] }) {
  const lead = results[0];
  const questions: { question: string; answer: string; source?: string; url?: string }[] = [];
  if (panel) {
    questions.push({ question: 'What is ' + panel.title + ' known for?', answer: panel.description, source: panel.source });
    questions.push(...(panel.facts ?? []).slice(0, 2).map((fact) => ({
      question: factQuestion(panel.title, fact),
      answer: fact.value,
      source: panel.source,
    })));
  }
  if (lead && lead.snippet !== panel?.description) {
    questions.push({ question: 'Where can I learn more?', answer: lead.snippet, source: lead.title, url: lead.url });
  }
  if (!questions.length) return null;

  return <section className="paa" aria-labelledby="people-also-ask">
    <h2 id="people-also-ask">People also ask</h2>
    {questions.map(({ question, answer, source, url }, index) => <details key={index}>
      <summary>{question}<ChevronDown size={18} aria-hidden="true" /></summary>
      <div className="paa-answer">
        <p>{answer}</p>
        {source && (url
          ? <a href={url} target="_blank" rel="noopener noreferrer">{source}</a>
          : <span>{source}</span>)}
      </div>
    </details>)}
  </section>;
}

export function RelatedSearches({ name, panel }: { name: string; panel?: Panel }) {
  const subject = panel?.title ?? name;
  const terms = panel?.facts?.map(({ label }) => label.toLowerCase()) ?? [];
  const related = [...new Set([...terms, 'background', 'interviews', 'photos', 'recent news']
    .map((term) => subject + ' ' + term)
    .filter((query) => query.length <= MAX_NAME_LENGTH))].slice(0, 6);
  if (!related.length) return null;

  return <section className="related" aria-labelledby="related-searches">
    <h2 id="related-searches">Related searches</h2>
    <div className="related-list">
      {related.map((query) => <a key={query} href={searchPath(query)}>
        <Search size={16} aria-hidden="true" />
        <span>{query}</span>
        <ArrowRight size={16} aria-hidden="true" />
      </a>)}
    </div>
  </section>;
}

export function Extras() {
  return <div className="extras">
    <section className="stories">
      <h2>Top stories</h2>
      <article>
        <span className="display-url">Fiction · The Neighborhood Desk</span>
        <h3 className="result-title">Ordinary Tuesday receives unexpectedly good reviews</h3>
      </article>
      <article>
        <span className="display-url">Fiction · The Small Print</span>
        <h3 className="result-title">Local committee adjourns early, everyone home by seven</h3>
      </article>
    </section>
  </div>;
}
