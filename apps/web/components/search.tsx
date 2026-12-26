'use client';

import { useEffect, useRef, useState } from 'react';
import { firstName, PAGE_SIZE, searchPath, type Lookup, type Panel, type Result } from '../../../packages/shared/profile';
import { AppsButton, Brand, Rail, SearchBox } from './brand';
import { Challenge } from './challenge';
import { copyText, responseData, write } from './api';
import { Extras, ImageGrid, ImagePack, KnowledgePanel, MediaCards, PeopleAlsoAsk, RelatedSearches, ResultCards } from './results';

type WebImage = { title: string; url: string; thumb: string };
type Tab = 'all' | 'vid' | 'isch' | 'shorts' | 'map' | 'nws';

const TABS: { id: Tab; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'vid', label: 'Videos' },
  { id: 'isch', label: 'Images' },
  { id: 'shorts', label: 'Short videos' },
  { id: 'map', label: 'Maps' },
  { id: 'nws', label: 'News' },
];

function firstTab(params: URLSearchParams): Tab {
  const value = params.get('tbm');
  return TABS.some((tab) => tab.id === value) ? value as Tab : 'all';
}

function tabHref(name: string, tab: Tab) {
  const params = new URLSearchParams();
  if (name) params.set('q', name);
  if (tab !== 'all') params.set('tbm', tab);
  const query = params.toString();
  return '/search' + (query ? '?' + query : '');
}

function TabIcon({ id }: { id: Tab | 'more' | 'tools' }) {
  if (id === 'all') return <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path fill="currentColor" d="M15.5 14h-.79l-.28-.27A6.47 6.47 0 0 0 16 9.5 6.5 6.5 0 1 0 9.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14"/></svg>;
  if (id === 'vid') return <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path fill="currentColor" d="M4 6h12v12H4zm14 3.5 4-2.5v10l-4-2.5z"/></svg>;
  if (id === 'isch') return <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path fill="currentColor" d="M4 5h16v14H4zm2 10 3.5-4.5 2.5 3 3.5-4.5L18 15z"/></svg>;
  if (id === 'shorts') return <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path fill="currentColor" d="M8 3h8a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zm3 5v8l6-4z"/></svg>;
  if (id === 'map') return <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path fill="currentColor" d="M12 2a7 7 0 0 0-7 7c0 5.25 7 13 7 13s7-7.75 7-13a7 7 0 0 0-7-7zm0 9.5A2.5 2.5 0 1 1 12 6a2.5 2.5 0 0 1 0 5.5z"/></svg>;
  if (id === 'nws') return <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path fill="currentColor" d="M5 4h11v16H5zm13 3h1v13H7v-1h11zM7 8h7v2H7zm0 4h7v2H7z"/></svg>;
  if (id === 'more') return <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path fill="currentColor" d="M6 10a2 2 0 1 1 0 4 2 2 0 0 1 0-4zm6 0a2 2 0 1 1 0 4 2 2 0 0 1 0-4zm6 0a2 2 0 1 1 0 4 2 2 0 0 1 0-4z"/></svg>;
  return <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path fill="currentColor" d="M4 7h10v2H4zm12 0h4v2h-4zM4 15h4v2H4zm6 0h10v2H10zM14 5h2v6h-2zm-6 8h2v6H8z"/></svg>;
}

export function Search({ initialQuery = '', initialTab = '' }: { initialQuery?: string; initialTab?: string }) {
  const initialParams = new URLSearchParams();
  if (initialQuery) initialParams.set('q', initialQuery);
  if (initialTab) initialParams.set('tbm', initialTab);
  const [name, setName] = useState(firstName(initialParams));
  const [tab, setTab] = useState<Tab>(firstTab(initialParams));
  const [loaded, setLoaded] = useState(false);
  const [lookup, setLookup] = useState<Lookup>();
  const [web, setWeb] = useState<{ results: Result[]; panel?: Panel; photo?: string; images?: WebImage[] }>();
  const [webError, setWebError] = useState('');
  const [error, setError] = useState('');
  const [page, setPage] = useState(1);
  const [reporting, setReporting] = useState(false);
  const [challenge, setChallenge] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [toolsOpen, setToolsOpen] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const q = firstName(params);
    setName(q);
    setTab(firstTab(params));
    setLoaded(true);
    if (!q) return;
    document.title = q + ' · Googule';
    const abort = new AbortController();
    fetch('/api/profile' + searchPath(q).slice(7), { signal: abort.signal })
      .then(responseData<Lookup>)
      .then((data) => {
        setLookup(data);
        if (data.status !== 'missing') return;
        return fetch('/api/web' + searchPath(q).slice(7), { signal: abort.signal })
          .then(responseData<{ results: Result[]; panel?: Panel; photo?: string; images?: WebImage[] }>)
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
  const results = profile?.results ?? live ?? [];
  const images = web?.images ?? (web?.photo ? [{ title: name, url: web.results[0]?.url ?? web.photo, thumb: web.photo }] : []);
  const total = profile ? Math.ceil(profile.results.length / PAGE_SIZE) : 0;
  const start = (page - 1) * PAGE_SIZE;
  const query = searchPath(name).slice('/search'.length);
  const webSearchUrl = 'https://www.google.com/search' + query;
  const shown = profile ? profile.results.slice(start, start + PAGE_SIZE) : live ?? [];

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
      {TABS.map((item) => <a key={item.id} className={'search-tab' + (tab === item.id ? ' current' : '')} href={tabHref(name, item.id)} aria-current={tab === item.id ? 'page' : undefined}>
        <TabIcon id={item.id} />{item.label}
      </a>)}
      <div className="search-more">
        <button type="button" className="search-tab" aria-expanded={moreOpen} onClick={() => setMoreOpen((open) => !open)}>
          <TabIcon id="more" />More
        </button>
        {moreOpen && <div className="search-more-menu">
          <a href={name ? '/create' + query : '/create'}>Profiles</a>
        </div>}
      </div>
      <button type="button" className="search-tab search-tools" aria-pressed={toolsOpen} onClick={() => setToolsOpen((open) => !open)}>
        <TabIcon id="tools" />Tools
      </button>
    </nav>
    {toolsOpen && <div className="search-tools-row">
      <span>Any time</span>
      <span>All results</span>
    </div>}
    <main className="search-main">
      {!loaded || (name && !lookup && !error) || (missing && !web && !webError) ? <p className="result-stats" role="status">Loading results…</p> : null}
      {loaded && !name && <p className="result-stats">Enter a name to see its search page.</p>}
      {error && <p className="error" role="alert">{error}</p>}
      {lookup?.status === 'unavailable' && <h1 className="empty-title">This name is unavailable.</h1>}
      {(profile || (missing && (web || webError))) && <>
        <div className="result-heading">
          <h1 ref={heading} tabIndex={-1} className="sr-only">Search results for {name}</h1>
          {results.length > 0 && <p className="result-stats" role="status">About {results.length} result{results.length === 1 ? '' : 's'}</p>}
        </div>
        {missing && !live && <section className="web-fallback" aria-labelledby="missing-profile">
          <h2 id="missing-profile">No Googule profile for {name}</h2>
          <p>{webError || 'Live results could not be loaded. You can open regular web results or create a profile.'}</p>
          <div className="actions">
            <a className="primary" href={webSearchUrl} target="_blank" rel="noopener noreferrer">
              Open web results<span className="sr-only"> (opens in a new tab)</span>
            </a>
            <a className="secondary" href={'/create' + query}>Create a profile</a>
          </div>
        </section>}
        {missing && live && <p className="web-note">No parody profile is saved for this name, so these are live web results.</p>}
        <div className="results-grid">
          <div className="results-column">
            {tab === 'isch' && <ImageGrid images={images} />}
            {tab === 'vid' && <MediaCards results={shown} images={images} />}
            {tab === 'shorts' && <MediaCards results={shown} images={images} shorts />}
            {tab === 'map' && <section className="map-panel" aria-label="Map">
              <div className="map-canvas" aria-hidden="true" />
              <div className="map-copy">
                <h2>{web?.panel?.title ?? profile?.panel?.title ?? name}</h2>
                <p className="subtle">{web?.panel?.subtitle ?? profile?.panel?.subtitle ?? 'Place results'}</p>
                <p>{web?.panel?.description ?? profile?.panel?.description ?? 'Map results for this name.'}</p>
              </div>
            </section>}
            {tab === 'nws' && shown.length > 0 && <MediaCards results={shown} images={images} />}
            {tab === 'all' && shown.length > 0 && <>
              <ResultCards results={shown.slice(0, 3)} start={profile ? start : 0} />
              {images.length > 0 && <ImagePack images={images} href={tabHref(name, 'isch')} />}
              {shown.length > 3 && <ResultCards results={shown.slice(3)} start={(profile ? start : 0) + 3} />}
            </>}
            {profile && tab === 'all' && total > 1 && <nav className="pagination" aria-label="Results pages">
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
            {tab === 'all' && results.length > 0 && <PeopleAlsoAsk name={name} panel={profile?.panel ?? web?.panel} />}
            {profile && tab === 'all' && <Extras />}
            {tab === 'all' && results.length > 0 && <RelatedSearches name={name} results={results} />}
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
          {tab === 'all' && <KnowledgePanel
            panel={profile?.panel ?? web?.panel}
            photo={lookup?.status === 'published' && lookup.hasPhoto ? '/api/photo' + query : web?.photo}
          />}
        </div>
      </>}
    </main>
  </>;
}
