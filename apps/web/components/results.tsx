import { Star, ChevronDown, EllipsisVertical, Globe, Search, X } from 'lucide-react';
import { useId, useState, type ReactNode } from 'react';
import { MAX_QUERY_LENGTH } from '../../../packages/shared/debate';
import { normalizeName, validSearchPhrase, resultDestination, searchPath, type Panel, type PanelFact, type Profile, type Result } from '../../../packages/shared/profile';

const referenceNames = new Map([
  ['en.wikipedia.org', 'Wikipedia'],
  ['en.wiktionary.org', 'Wiktionary'],
]);

// Local copies keep profile views private. Never fetch arbitrary user-entered domains.
const sites = new Map([
  ['mishalshanavas.in', { name: 'Mishal Shanavas', favicon: '/source-favicons/mishalshanavas.ico' }],
  ['github.com', { name: 'GitHub', favicon: '/source-favicons/github.ico' }],
  ['linkedin.com', { name: 'LinkedIn', favicon: '/source-favicons/linkedin.ico' }],
  ['aur.archlinux.org', { name: 'Arch User Repository', favicon: '/source-favicons/archlinux.png' }],
  ['sahrdaya.ac.in', { name: 'Sahrdaya College', favicon: '/source-favicons/sahrdaya.ico' }],
  ['cloud-atlas.example', { name: 'Cloud Atlas', favicon: '/source-favicons/cloud-atlas.png' }],
  ['field-notes.example', { name: 'Field Notes', favicon: '/source-favicons/field-notes.png' }],
  ['teacup-greenhouse.example', { name: 'Teacup Greenhouse', favicon: '/source-favicons/teacup-greenhouse.png' }],
  ['second-wind.example', { name: 'Second Wind Repair Club', favicon: '/source-favicons/second-wind.png' }],
  ['matchbox-library.example', { name: 'Matchbox Library', favicon: '/source-favicons/matchbox-library.png' }],
]);

const resultDate = new Intl.DateTimeFormat('en-US', {
  month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC',
});

export function resultSite(address: string) {
  const host = address.trim().replace(/^https?:\/\//i, '').split(/[/?#]/)[0]
    .toLowerCase().replace(/^www\./, '').replace(/:\d+$/, '').replace(/\.$/, '');
  return sites.get(/^[a-z]{2}\.linkedin\.com$/.test(host) ? 'linkedin.com' : host);
}

export function ResultSource({ displayUrl, favicon, url, addressField }: Pick<Result, 'displayUrl' | 'favicon' | 'url'> & {
  addressField?: ReactNode;
}) {
  const aboutId = useId();
  const [failedIcon, setFailedIcon] = useState<string>();
  if (!addressField && !url && displayUrl === 'profile.example') {
    return <div className="result-source"><span className="source-name">Profile notes</span></div>;
  }
  if (!addressField && !url && displayUrl.startsWith('playground.example/')) {
    return <div className="result-source"><span className="source-name">Playful result</span></div>;
  }
  const parts = displayUrl.trim().replace(/^https?:\/\//i, '').split(/[/?#]/);
  const site = parts[0].toLowerCase().replace(/^www\./, '').replace(/:\d+$/, '').replace(/\.$/, '');
  const source = resultSite(displayUrl);
  const reference = referenceNames.get(site);
  const path = parts.filter(Boolean).map((part, index) =>
    reference && index > 0 ? part.replaceAll('_', ' ') : part);
  const icon = favicon?.startsWith('data:image/webp;') ? favicon : source?.favicon ?? favicon;
  const label = source?.name ?? reference ?? site;
  const hue = Array.from(site).reduce((value, letter) => (value * 31 + (letter.codePointAt(0) ?? 0)) % 360, 0);
  const monogram = reference ? reference[0] : Array.from(site.split('.')[0].replace(/[^\p{L}\p{N}]/gu, '').toUpperCase()).slice(0, 2).join('');

  const identity = <>
    <span className="source-mark" aria-hidden="true"
      style={source ? undefined : { backgroundColor: `hsl(${hue} 38% 93%)`, color: `hsl(${hue} 40% 27%)` }}>
      {icon && failedIcon !== icon
        ? <img src={icon} alt="" loading="lazy" width={28} height={28} referrerPolicy="no-referrer" onError={() => setFailedIcon(icon)} />
        : monogram || <Globe size={14} />}
    </span>
    <span className="source-text">
      <span className="source-name">{label || parts[0] || 'Page URL'}</span>
      {addressField ?? <span className="display-url">{path.join(' › ')}</span>}
    </span>
  </>;
  if (addressField) return <div className="result-source">{identity}</div>;
  return <div className="result-source">
    {url ? <a className="source-link" href={url} target="_blank" rel="noopener noreferrer">{identity}</a> : identity}
    <button type="button" className="source-info" popoverTarget={aboutId} aria-label={'About this result from ' + label}>
      <EllipsisVertical size={16} aria-hidden="true" />
    </button>
    <div id={aboutId} popover="auto" className="source-about" role="dialog" aria-label="About this result">
      <button type="button" className="source-info" popoverTarget={aboutId} popoverTargetAction="hide" aria-label="Close">
        <X size={20} aria-hidden="true" />
      </button>
      <h3>About this result</h3>
      <p>{url ? 'This web result links to ' + site + '.' : 'This result is part of a Googule parody. The displayed address is illustrative.'}</p>
      {url ? <a href={url} target="_blank" rel="noopener noreferrer">{url}</a> : <span>{displayUrl}</span>}
    </div>
  </div>;
}

function highlightTerms(text: string, terms: Set<string>) {
  if (!terms.size) return text;
  return text.split(/([\p{L}\p{M}\p{N}]+)/u).map((part, index) =>
    terms.has(part.toLowerCase()) ? <strong key={index}>{part}</strong> : part);
}

export type RenderResult = (index: number, content: ReactNode) => ReactNode;

export function ResultCards({ results, start = 0, query = '', pictures = [], compact = false, renderResult, originalResults }: {
  results: Result[];
  originalResults?: Result[];
  compact?: boolean;
  pictures?: string[];
  start?: number;
  query?: string;
  renderResult?: RenderResult;
}) {
  const terms = new Set(query.toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu));
  return <ol className="result-list" start={start + 1}>
    {results.map((result, index) => {
      const url = result.url ?? resultDestination(result.displayUrl)?.href;
      const thumbnail = result.thumbnail === undefined ? undefined : pictures[result.thumbnail];
      const date = result.date && Number.isFinite(Date.parse(result.date))
        ? <time dateTime={result.date}>{resultDate.format(new Date(result.date))}</time> : null;
      const originalIndex = originalResults ? originalResults.indexOf(result) : index;
      const content = <>
        {result.featured && <small className="feature-label"><Star size={12}/> Featured</small>}
        {thumbnail && <img className="result-thumbnail" src={thumbnail} alt="" loading="lazy" />}
        {result.displayUrl && <ResultSource displayUrl={result.displayUrl} favicon={result.favicon} url={url} />}
        <h3 className="result-title">{url
          ? <a href={url} target="_blank" rel="noopener noreferrer">{result.title}</a>
          : <span>{result.title}</span>}</h3>
        {compact ? date : (date || result.snippet.trim() !== result.title.trim()) && <p className="result-snippet">
          {date && <>{date} · </>}
          {highlightTerms(result.snippet, terms)}
        </p>}
      </>;
      return <li className="result-card" key={start + index} data-result-index={renderResult ? originalIndex : undefined}>
        {renderResult ? renderResult(originalIndex, content) : content}
      </li>;
    })}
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

function PhotoGallery({ pictures, label }: { pictures: string[]; label: string }) {
  const [current, setCurrent] = useState(0);
  const index = current < pictures.length ? current : 0;
  return <div className="search-gallery">
    <img src={pictures[index]} alt={label + ', photo ' + (index + 1) + ' of ' + pictures.length}/>
    <div>{pictures.map((src, i) => <button key={i} type="button" aria-label={'Show photo ' + (i + 1)}
      aria-pressed={index === i} onClick={() => setCurrent(i)}><img src={src} alt=""/></button>)}</div>
  </div>;
}

export function KnowledgePanel({ website, panel, photo, extraPhotos = [], photoLabel, inSearch = false }: {
  website?: URL; panel?: Profile['panel']; photo?: string; extraPhotos?: string[]; photoLabel?: string; inSearch?: boolean;
}) {
  if (!panel && !photo) return null;
  const picture = photo && (extraPhotos.length
    ? <PhotoGallery key={photo} pictures={[photo, ...extraPhotos]} label={photoLabel ?? panel?.title ?? 'Profile photo'} />
    : <img src={photo} alt={photoLabel ?? 'Profile photo'} />);
  return <aside className={inSearch ? 'knowledge knowledge-search' : 'knowledge'} aria-label="Knowledge panel">
    {(!inSearch || !panel) && picture}
    {panel && <div className="knowledge-copy">
      {!inSearch && photo && panel.photoCredit && <small>{panel.photoCredit}</small>}
      <h2>{inSearch ? 'About' : panel.title}</h2>
      {!inSearch && panel.subtitle && <p className="subtle">{panel.subtitle}</p>}
      {inSearch && website && <a className="profile-website" href={website.href} target="_blank" rel="noopener noreferrer">
        <Globe size={15}/>{website.hostname.replace(/^www\./, '')}
      </a>}
      {inSearch && picture}
      <p>{panel.description}</p>
      {panel.source && <p className="knowledge-source">{panel.source}</p>}
      {!!panel.facts?.length && <dl className="knowledge-facts">
        {panel.facts.map((fact, index) => <div key={index}>
          <dt>{fact.label}</dt>
          <dd>{fact.value}</dd>
        </div>)}
      </dl>}
    </div>}
  </aside>;
}

function factQuestion(title: string, fact: PanelFact) {
  switch (fact.label) {
    case 'Location': return 'Where is ' + title + ' based?';
    case 'Focus': return 'What does ' + title + ' specialize in?';
    case 'Projects': return 'What has ' + title + ' built?';
    case 'Born': return 'When was ' + title + ' born?';
    case 'Died': return 'When did ' + title + ' die?';
    case 'Occupation': return 'What work is ' + title + ' known for?';
    case 'Awards': return 'What awards has ' + title + ' received?';
    case 'Educated at': return 'Where did ' + title + ' study?';
    default: return 'What is listed under “' + fact.label + '”?';
  }
}

export function profileQuestions(panel: Panel | undefined, results: Result[]) {
  if (panel?.hiddenSections?.includes('questions')) return [];
  if (panel?.questions?.length) return panel.questions;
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
  if (lead?.snippet.trim() && lead.snippet !== panel?.description) {
    questions.push({ question: 'Where can I learn more?', answer: lead.snippet, source: lead.title, url: lead.url ?? resultDestination(lead.displayUrl)?.href });
  }
  return questions;
}

export function PeopleAlsoAsk({ panel, results }: { panel?: Panel; results: Result[] }) {
  return <QuestionList questions={profileQuestions(panel, results)} />;
}

export function QuestionList({ questions }: { questions: { question: string; answer: string; source?: string; url?: string }[] }) {
  const headingId = useId();
  if (!questions.length) return null;

  return <section className="paa" aria-labelledby={headingId}>
    <h2 id={headingId}>People also ask</h2>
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

export function relatedTerms(name: string, panel?: Panel) {
  const subject = panel?.title && validSearchPhrase(normalizeName(panel.title), MAX_QUERY_LENGTH) ? panel.title : name;
  const terms = panel?.facts?.map(({ label }) => label.toLowerCase()) ?? [];
  const custom = panel?.relatedSearches?.filter(query => validSearchPhrase(normalizeName(query), MAX_QUERY_LENGTH));
  const related = custom?.length ? [...new Map(custom.map(term => [normalizeName(term), term])).values()] : [...new Set([...terms, 'background', 'interviews', 'photos', 'recent news']
    .map((term) => subject + ' ' + term)
    .filter((query) => validSearchPhrase(normalizeName(query), MAX_QUERY_LENGTH)))].slice(0, 6);
  return { subject, custom: !!custom?.length, related: panel?.hiddenSections?.includes('relatedSearches') ? [] : related };
}

export function RelatedSearches({ name, panel, newTab }: { name: string; panel?: Panel; newTab?: boolean }) {
  const { subject, custom, related } = relatedTerms(name, panel);
  const headingId = useId();
  if (!related.length) return null;

  return <section className="related" aria-labelledby={headingId}>
    <h2 id={headingId}>People also search for</h2>
    <div className="related-list">
      {related.map((query) => <a key={query} href={searchPath(query)} target={newTab ? "_blank" : undefined} rel={newTab ? "noopener noreferrer" : undefined}>
        <span>{custom ? query : <>{subject} <strong>{query.slice(subject.length + 1)}</strong></>}</span>
        <Search size={18} aria-hidden="true" />
      </a>)}
    </div>
  </section>;
}
