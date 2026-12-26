'use client';

import { Flag, Search as SearchIcon, Share2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { firstName, PAGE_SIZE, searchPath, webSearchUrl, type Lookup } from '../../../packages/shared/profile';
import { Brand, SearchBox } from './brand';
import { Challenge } from './challenge';
import { copyText, responseData, write } from './api';
import { ProfileAsk } from './profile-ask';
import { Extras, ImageGrid, KnowledgePanel, PeopleAlsoAsk, RelatedSearches, ResultCards } from './results';
import { SearchNavigation, searchView, searchViewPath, selectResults, viewLabels } from './search-navigation';

const searchInputId = 'results-search-input';

export function Search({ demoPhoto }: {
  demoPhoto?: { name: string; src: string; alt: string };
}) {
  const [name, setName] = useState('');
  const [view, setView] = useState<ReturnType<typeof searchView>>('all');
  const [newest, setNewest] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [lookup, setLookup] = useState<Lookup>();
  const [error, setError] = useState('');
  const [page, setPage] = useState(1);
  const [reporting, setReporting] = useState(false);
  const [challenge, setChallenge] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [message, setMessage] = useState('');
  const [shareStatus, setShareStatus] = useState('');
  const [askOpen, setAskOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const q = firstName(params);
    setName(q);
    setView(searchView(params));
    setNewest(params.get('sort') === 'newest');
    setLoaded(true);
    if (!q) return;
    document.title = q + ' · Googule';
    const abort = new AbortController();
    fetch('/api/profile' + searchPath(q).slice(7), { signal: abort.signal })
      .then(responseData<Lookup>)
      .then((result) => {
        if (abort.signal.aborted) return;
        setLookup(result);
        if (result.status === 'missing') window.location.replace(webSearchUrl(q));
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

  const webUrl = lookup?.status === 'missing' ? webSearchUrl(name) : undefined;
  const profile = lookup?.status === 'published' ? lookup.profile : undefined;
  const results = profile ? selectResults(profile.results, view, newest) : [];
  const total = Math.ceil(results.length / PAGE_SIZE);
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

  async function copySearchLink() {
    const status = await copyText(new URL(searchViewPath(name, view, newest), location.origin).href);
    setShareStatus(status === 'Link copied.' ? status : 'Copy the link from the address bar.');
  }

  return <>
    <aside className="search-rail" aria-label="Search shortcuts">
      <Brand size="compact" />
      <button className="rail-btn" type="button" aria-label="Focus search" title="Focus search"
        onClick={() => document.getElementById(searchInputId)?.focus()}>
        <SearchIcon size={19} aria-hidden="true" />
      </button>
      {profile && <a className="rail-btn search-rail-report" href="#report-name"
        aria-label="Report this name" title="Report this name"><Flag size={18} aria-hidden="true" /></a>}
    </aside>
    <header className="search-header">
      <Brand size="compact" />
      <SearchBox initial={name} key={name} inputId={searchInputId} askOpen={askOpen} onAsk={() => setAskOpen((open) => !open)} />
      {name && <div className="search-share">
        <button type="button" onClick={copySearchLink} aria-label="Copy search link" title="Copy search link">
          <Share2 size={18} aria-hidden="true" />
        </button>
        <span className="search-share-status" role="status">{shareStatus}</span>
      </div>}
      {name && <SearchNavigation name={name} view={view} newest={newest} />}
    </header>
    <main className="search-main">
      {askOpen && <ProfileAsk profile={profile} name={name} />}
      {(!loaded || (name && !lookup && !error)) && <p className="result-stats" role="status">Loading results…</p>}
      {loaded && !name && <p className="result-stats">Enter a name to search for a profile.</p>}
      {error && <p className="error" role="alert">{error}</p>}
      {lookup?.status === 'unavailable' && <h1 className="empty-title">This name is unavailable.</h1>}
      {webUrl && <p role="status"><a href={webUrl} referrerPolicy="no-referrer">Search Google for “{name}”</a></p>}
      {profile && <>
        <h1 ref={heading} tabIndex={-1} className="sr-only">{viewLabels[view]} results for {name}</h1>
        <div className="results-grid">
          <div className="results-column">
            {view === 'images' ? <ImageGrid images={photo ? [{ title: profile.panel?.title ?? name, url: photo, thumb: photo }] : []} /> : <>
              {results.length > 0 ? <ResultCards results={results.slice(start, start + PAGE_SIZE)} start={start} /> :
                <p className="result-stats">No results in {viewLabels[view]} for “{name}”.</p>}
              {total > 1 && <nav className="pagination pagination-pages" aria-label="Results pages">
                {page > 1 && <button onClick={() => goToPage(page - 1)}>Previous</button>}
                {Array.from({ length: total }, (_, index) => index + 1).map((number) =>
                  <button key={number} aria-current={number === page ? 'page' : undefined} aria-label={'Page ' + number}
                    onClick={() => goToPage(number)}>{number}</button>)}
                {page < total && <button onClick={() => goToPage(page + 1)}>Next</button>}
              </nav>}
              {view === 'all' && <>
                <PeopleAlsoAsk panel={profile.panel} results={profile.results} />
                <Extras />
                <RelatedSearches name={name} panel={profile.panel} />
              </>}
            </>}
          </div>
          {view === 'all' && <KnowledgePanel panel={profile.panel} photo={photo}
            photoLabel={approvedPhoto ? undefined : placeholder?.alt} inSearch />}
        </div>
      </>}
      {profile && <div id="report-name" className="report" tabIndex={-1}>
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
