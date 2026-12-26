import type { Profile, Result } from '../../../packages/shared/profile';

function siteLabel(displayUrl: string) {
  return displayUrl.split(/[/?#]/)[0] || displayUrl;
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
          <span className="display-url">{result.displayUrl}</span>
        </span>
      </div>
      <h3 className="result-title">{result.url
        ? <a href={result.url} target="_blank" rel="noopener noreferrer">{result.title}</a>
        : <span>{result.title}</span>}</h3>
      <p className="result-snippet">{result.date && <><time dateTime={result.date}>{result.date}</time> — </>}{result.snippet}</p>
    </li>)}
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
    </div>}
  </aside>;
}

export function Extras() {
  return <div className="extras">
    <section className="paa">
      <h2>People also ask</h2>
      <details><summary>How does everyday fame work?</summary><p>Usually it begins with a small achievement and someone nearby who remembers it.</p></details>
      <details><summary>Can I write my own results?</summary><p>Yes. Create a parody profile and save your private edit link to update it later.</p></details>
    </section>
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
