'use client';

import { useEffect, useRef, useState } from 'react';
import { firstName, PAGE_SIZE, searchPath, type Lookup, type Panel, type Result } from '../../../packages/shared/profile';
import { AppsButton, Brand, Rail, SearchBox } from './brand';
import { Challenge } from './challenge';
import { copyText, responseData, write } from './api';
import { Extras, KnowledgePanel, ResultCards } from './results';

export function Search() {
  const [name, setName] = useState('');
  const [loaded, setLoaded] = useState(false);
  const [lookup, setLookup] = useState<Lookup>();
  const [web, setWeb] = useState<{ results: Result[]; panel?: Panel; photo?: string }>();
  const [webError, setWebError] = useState('');
  const [error, setError] = useState('');
  const [page, setPage] = useState(1);
  const [share, setShare] = useState('');
  const [shareMessage, setShareMessage] = useState('');
  const [webLinkMessage, setWebLinkMessage] = useState('');
  const [reporting, setReporting] = useState(false);
  const [challenge, setChallenge] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    const q = firstName(new URLSearchParams(location.search));
    setName(q);
    setLoaded(true);
    if (!q) return;
    document.title = q + ' · Googule';
    setShare(location.origin + searchPath(q));
    const abort = new AbortController();
    fetch('/api/profile' + searchPath(q).slice(7), { signal: abort.signal })
      .then(responseData<Lookup>)
      .then((data) => {
        setLookup(data);
        if (data.status !== 'missing') return;
        return fetch('/api/web' + searchPath(q).slice(7), { signal: abort.signal })
          .then(responseData<{ results: Result[]; panel?: Panel; photo?: string }>)
          .then(setWeb)
          .catch((err: Error) => { if (err.name !== 'AbortError') setWebError(err.message); });
      })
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
  const live = missing ? web?.results : undefined;
  const total = profile ? Math.ceil(profile.results.length / PAGE_SIZE) : 0;
  const start = (page - 1) * PAGE_SIZE;
  const query = searchPath(name).slice('/search'.length);
  const webSearchUrl = 'https://www.google.com/search' + query;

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
        <AppsButton />
        <a className="signin" href="/create">Create</a>
      </div>
    </header>
    <nav className="search-tabs" aria-label="Search types">
      <span className="search-tab current">All</span>
      <a className="search-tab" href={name ? '/create' + query : '/create'}>Profiles</a>
    </nav>
    <main className="search-main">
      {!loaded || (name && !lookup && !error) || (missing && !web && !webError) ? <p className="result-stats" role="status">Loading results…</p> : null}
      {loaded && !name && <p className="result-stats">Enter a name to see its search page.</p>}
      {error && <p className="error" role="alert">{error}</p>}
      {lookup?.status === 'unavailable' && <h1 className="empty-title">This name is unavailable.</h1>}
      {(profile || (missing && (web || webError))) && <>
        <div className="result-heading">
          <h1 ref={heading} tabIndex={-1} className="sr-only">Search results for {name}</h1>
          {profile && <p className="result-stats" role="status">About {profile.results.length} result{profile.results.length === 1 ? '' : 's'}</p>}
          {live && <p className="result-stats" role="status">About {live.length} result{live.length === 1 ? '' : 's'}</p>}
          <button className="text-button" onClick={async () => setShareMessage(await copyText(share))}>Copy search link</button>
        </div>
        {shareMessage && <div className="inline-status"><p role="status">{shareMessage}</p>{shareMessage !== 'Link copied.' &&
          <input aria-label="Search link" readOnly value={share} onFocus={(event) => event.currentTarget.select()} />}</div>}
        {missing && <section className="web-fallback" aria-labelledby="missing-profile">
          <h2 id="missing-profile">{live ? 'Live web results for ' + name : 'No Googule profile for ' + name}</h2>
          <p>{live
            ? 'No parody profile is saved for this name, so these are live web results.'
            : webError || 'Live results could not be loaded. You can open regular web results or create a profile.'}</p>
          <div className="actions">
            {!live && <a className="primary" href={webSearchUrl} target="_blank" rel="noopener noreferrer">
              Open web results<span className="sr-only"> (opens in a new tab)</span>
            </a>}
            <a className="secondary" href={'/create' + query}>Create a profile</a>
            {!live && <button className="text-button" onClick={async () => setWebLinkMessage(await copyText(webSearchUrl))}>Copy web search link</button>}
          </div>
          {webLinkMessage && <div className="inline-status">
            <p role="status">{webLinkMessage}</p>
            {webLinkMessage !== 'Link copied.' &&
              <input aria-label="Web search link" value={webSearchUrl} readOnly onFocus={(event) => event.currentTarget.select()} />}
          </div>}
        </section>}
        <div className="results-grid">
          <div className="results-column">
            {live && <ResultCards results={live} />}
            {profile && <>
              <ResultCards results={profile.results.slice(start, start + PAGE_SIZE)} start={start} />
              {total > 1 && <nav className="pagination" aria-label="Results pages">
                <div className="pagination-word" aria-hidden="true">
                  <span className="letter-blue">G</span>
                  <span className="letter-red">o</span>
                  <span className="letter-yellow">o</span>
                  <span className="letter-blue">g</span>
                  <span className="letter-green">u</span>
                  <span className="letter-red">l</span>
                  <span className="letter-yellow">e</span>
                </div>
                <div className="pagination-pages">
                  {page > 1 && <button onClick={() => goToPage(page - 1)}>Previous</button>}
                  {Array.from({ length: total }, (_, index) => index + 1).map((number) =>
                    <button key={number} aria-current={number === page ? 'page' : undefined} aria-label={'Page ' + number}
                      onClick={() => goToPage(number)}>{number}</button>)}
                  {page < total && <button onClick={() => goToPage(page + 1)}>Next</button>}
                </div>
              </nav>}
              <Extras />
            </>}
            <div className="report">
              {!reporting && <button className="text-button" onClick={() => { setMessage(''); setReporting(true); }}>Report this name</button>}
              {reporting && <>
                <p>Report results that contain abuse or inappropriate content.</p>
                <Challenge key={attempt} action="report" onToken={setChallenge} />
                <div className="actions"><button className="secondary" onClick={report} disabled={!challenge || busy}>Submit report</button>
                  <button className="text-button" onClick={() => { setReporting(false); setChallenge(''); }}>Cancel</button></div>
              </>}
              <p role="status">{message}</p>
            </div>
          </div>
          <KnowledgePanel
            panel={profile?.panel ?? web?.panel}
            photo={lookup?.status === 'published' && lookup.hasPhoto ? '/api/photo' + query : web?.photo}
          />
        </div>
      </>}
    </main>
  </>;
}
