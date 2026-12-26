import type { Profile, Result } from '../../../packages/shared/profile';

function siteLabel(displayUrl: string) {
  return displayUrl.split(/[/?#]/)[0] || displayUrl;
}

function crumbUrl(displayUrl: string) {
  return displayUrl.replace(/^https?:\/\//, '').split(/[/?#]/).filter(Boolean).join(' › ');
}

function markLetter(displayUrl: string) {
  const label = siteLabel(displayUrl).replace(/^www\./i, '');
  return (label[0] || 'G').toUpperCase();
}

export function ResultCards({ results, start = 0 }: { results: Result[]; start?: number }) {
  return <ol className="result-list" start={start + 1}>
    {results.map((result, index) => <li className="result-card" key={start + index}>
      <div className="result-source">
        <span className="source-mark" aria-hidden="true">{markLetter(result.displayUrl)}</span>
        <span className="source-text">
          <span className="source-name">{siteLabel(result.displayUrl)}</span>
          <span className="display-url">{crumbUrl(result.displayUrl)}</span>
        </span>
      </div>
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
      <img src={image.thumb} alt={image.title} />
      <span>{image.title}</span>
    </a>)}
  </div>;
}

export function ImagePack({ images, href }: { images: { title: string; url: string; thumb: string }[]; href: string }) {
  if (!images.length) return null;
  return <section className="image-pack" aria-labelledby="image-pack">
    <div className="image-pack-head">
      <h2 id="image-pack">Images</h2>
      <a href={href}>More images</a>
    </div>
    <div className="image-pack-row">
      {images.slice(0, 8).map((image) => <a className="image-pack-card" key={image.thumb} href={image.url} target="_blank" rel="noopener noreferrer">
        <img src={image.thumb} alt={image.title} />
      </a>)}
    </div>
  </section>;
}

export function MediaCards({ results, images, shorts = false }: { results: Result[]; images?: { title: string; url: string; thumb: string }[]; shorts?: boolean }) {
  if (shorts) {
    return <div className="shorts-row">
      {results.map((result, index) => {
        const thumb = images?.[index % (images.length || 1)]?.thumb;
        const body = <>
          <span className="media-thumb">{thumb && <img src={thumb} alt="" />}<span className="media-play" aria-hidden="true">▶</span></span>
          <span>{result.title}</span>
        </>;
        return result.url
          ? <a className="short-card" key={index} href={result.url} target="_blank" rel="noopener noreferrer">{body}</a>
          : <div className="short-card" key={index}>{body}</div>;
      })}
    </div>;
  }
  return <ol className="media-list">
    {results.map((result, index) => {
      const thumb = images?.[index % (images.length || 1)]?.thumb;
      return <li className="media-card" key={index}>
        <span className="media-thumb">{thumb && <img src={thumb} alt="" />}<span className="media-play" aria-hidden="true">▶</span></span>
        <div>
          <span className="display-url">{result.displayUrl}</span>
          <h3 className="result-title">{result.url
            ? <a href={result.url} target="_blank" rel="noopener noreferrer">{result.title}</a>
            : <span>{result.title}</span>}</h3>
          <p className="result-snippet">{result.snippet}</p>
        </div>
      </li>;
    })}
  </ol>;
}

export function KnowledgePanel({ panel, photo, photoLabel }: { panel?: Profile['panel']; photo?: string; photoLabel?: string }) {
  if (!panel && !photo) return null;
  return <aside className="knowledge" aria-label="Knowledge panel">
    {photo && <img src={photo} alt={photoLabel ?? 'Profile photo'} />}
    {panel && <div className="knowledge-copy">
      <h2>{panel.title}</h2>
      {panel.subtitle && <p className="subtle">{panel.subtitle}</p>}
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

function displayName(name: string) {
  return name.replace(/\b\w/g, (letter) => letter.toUpperCase());
}

export function PeopleAlsoAsk({ name, panel }: { name: string; panel?: Profile['panel'] }) {
  const label = panel?.title ?? displayName(name);
  const about = panel?.description ?? 'Search results for this name can include profiles, pages, and public summaries.';
  return <section className="paa" aria-labelledby="people-also-ask">
    <h2 id="people-also-ask">People also ask</h2>
    <details>
      <summary>Who is {label}?</summary>
      <p>{about}</p>
    </details>
    <details>
      <summary>What is {label} known for?</summary>
      <p>{panel?.subtitle ? panel.title + ' · ' + panel.subtitle : about}</p>
    </details>
    <details>
      <summary>Where can I find more about {label}?</summary>
      <p>Open a result, or create a Googule profile if you want this name to show a custom search page.</p>
    </details>
  </section>;
}

export function RelatedSearches({ name, results }: { name: string; results: Result[] }) {
  const related = [...new Set([
    name + ' wikipedia',
    name + ' biography',
    ...results.map((result) => result.title),
  ].filter((title) => title && title.toLowerCase() !== name.toLowerCase()))].slice(0, 8);
  if (!related.length) return null;
  return <section className="related" aria-labelledby="related-searches">
    <h2 id="related-searches">Related searches</h2>
    <div className="related-list">
      {related.map((title) => <a key={title} href={'/search?' + new URLSearchParams({ q: title })}>
        <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M15.5 14h-.79l-.28-.27A6.47 6.47 0 0 0 16 9.5 6.5 6.5 0 1 0 9.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14"/></svg>
        <span>{title}</span>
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
