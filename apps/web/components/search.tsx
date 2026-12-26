'use client';

import { useEffect, useRef, useState } from 'react';
import { firstName, PAGE_SIZE, searchPath, type Lookup } from '../../../packages/shared/profile';
import { Brand, Rail, SearchBox } from './brand';
import { Challenge } from './challenge';
import { copyText, responseData, write } from './api';
import { Extras, ImageGrid, KnowledgePanel, PeopleAlsoAsk, RelatedSearches, ResultCards } from './results';

function imagePath(name: string) {
  return searchPath(name) + '&tbm=isch';
}

export function Search({ initialQuery = '', initialTab = '', demoPhoto }: {
  initialQuery?: string;
  initialTab?: string;
  demoPhoto?: { name: string; src: string; alt: string };
}) {
  const initialParams = new URLSearchParams();
  if (initialQuery) initialParams.set('q', initialQuery);
  if (initialTab) initialParams.set('tbm', initialTab);
  const [name, setName] = useState(firstName(initialParams));
  const [imagesOnly, setImagesOnly] = useState(initialParams.get('tbm') === 'isch');
  const [loaded, setLoaded] = useState(false);
  const [lookup, setLookup] = useState<Lookup>();
  const [error, setError] = useState('');
  const [page, setPage] = useState(1);
  const [reporting, setReporting] = useState(false);
  const [challenge, setChallenge] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const q = firstName(params);
    setName(q);
    setImagesOnly(params.get('tbm') === 'isch');
    setLoaded(true);
    if (!q) return;
    document.title = q + ' · Googule';
    const abort = new AbortController();
    fetch('/api/profile' + searchPath(q).slice(7), { signal: abort.signal })
      .then(responseData<Lookup>)
      .then(setLookup)
      .catch((err: Error) => { if (err.name !== 'AbortError') setError(err.message); });
    return () => abort.abort();
  }, []);

  async function report() {
    setBusy(true);
    setMessage('');
    try {
      const result = await write<{ status: string }>('/api/report', { name, challenge });
      setMessage(result.status === 'duplicate' ? 'You already reported this name.' : 'Thanks. Your report has been received.');
      setReporting(false);
    } catch (err) {
      setMessage((err as Error).message);
      setChallenge('');
      setAttempt((value) => value + 1);
    } finally { setBusy(false); }
  }

  const missing = lookup?.status === 'missing';
  const profile = lookup?.status === 'published' ? lookup.profile : undefined;
  const total = profile ? Math.ceil(profile.results.length / PAGE_SIZE) : 0;
  const start = (page - 1) * PAGE_SIZE;
  const query = searchPath(name).slice('/search'.length);
  const approvedPhoto = lookup?.status === 'published' && lookup.hasPhoto ? '/api/photo' + query : undefined;
  const placeholder = profile && demoPhoto?.name === name ? demoPhoto : undefined;
  const photo = approvedPhoto ?? placeholder?.src;

  function goToPage(number: number) {
    setPage(number);
    heading.current?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }

  return <>
    <Rail />
    <header className="search-header">
      <Brand />
      <SearchBox initial={name} key={name} />
      <div className="search-header-actions">
        <a className="signin" href={name ? '/create' + query : '/create'}>Create a profile</a>
      </div>
    </header>
    {profile && (photo || imagesOnly) && <nav className="search-tabs" aria-label="Profile views">
      <a className={'search-tab' + (!imagesOnly ? ' current' : '')} href={searchPath(name)} aria-current={!imagesOnly ? 'page' : undefined}>Results</a>
      <a className={'search-tab' + (imagesOnly ? ' current' : '')} href={imagePath(name)} aria-current={imagesOnly ? 'page' : undefined}>Profile photo</a>
    </nav>}
    <main className="search-main">
      {(!loaded || (name && !lookup && !error)) && <p className="result-stats" role="status">Loading results…</p>}
      {loaded && !name && <p className="result-stats">Enter a name to search for a profile.</p>}
      {error && <p className="error" role="alert">{error}</p>}
      {lookup?.status === 'unavailable' && <h1 className="empty-title">This name is unavailable.</h1>}
      {missing && <section className="no-results" aria-labelledby="no-results-heading">
        <h1 id="no-results-heading">No results found for “{name}”</h1>
        <div className="actions">
          <a className="primary" href={'/create' + query}>Create a profile</a>
        </div>
      </section>}
      {profile && <>
        <div className="result-heading">
          <h1 ref={heading} tabIndex={-1} className="sr-only">Search results for {name}</h1>
          {!imagesOnly && <p className="result-stats" role="status">{profile.results.length} parody result{profile.results.length === 1 ? '' : 's'}</p>}
        </div>
        <div className="results-grid">
          <div className="results-column">
            {imagesOnly ? <ImageGrid images={photo ? [{ title: profile.panel?.title ?? name, url: photo, thumb: photo }] : []} /> : <>
              <ResultCards results={profile.results.slice(start, start + PAGE_SIZE)} start={start} />
              {total > 1 && <nav className="pagination pagination-pages" aria-label="Results pages">
                {page > 1 && <button onClick={() => goToPage(page - 1)}>Previous</button>}
                {Array.from({ length: total }, (_, index) => index + 1).map((number) =>
                  <button key={number} aria-current={number === page ? 'page' : undefined} aria-label={'Page ' + number}
                    onClick={() => goToPage(number)}>{number}</button>)}
                {page < total && <button onClick={() => goToPage(page + 1)}>Next</button>}
              </nav>}
              <PeopleAlsoAsk panel={profile.panel} results={profile.results} />
              <Extras />
              <RelatedSearches name={name} panel={profile.panel} />
            </>}
          </div>
          {!imagesOnly && <KnowledgePanel panel={profile.panel} photo={photo} photoLabel={approvedPhoto ? undefined : placeholder?.alt} />}
        </div>
      </>}
      {(profile || missing) && <div className="report">
        {!reporting && <button className="text-button" onClick={() => { setMessage(''); setReporting(true); }}>Report this name</button>}
        {reporting && <>
          <p>Report results that contain abuse or inappropriate content.</p>
          <Challenge key={attempt} action="report" onToken={setChallenge} />
          <div className="actions">
            <button className="secondary" onClick={report} disabled={!challenge || busy}>Submit report</button>
            <button className="text-button" onClick={() => { setReporting(false); setChallenge(''); }}>Cancel</button>
          </div>
        </>}
        <p role="status">{message}</p>
      </div>}
    </main>
  </>;
}
