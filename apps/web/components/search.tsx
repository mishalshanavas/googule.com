'use client';

import { ArrowUp, SquarePen, Share2 } from 'lucide-react';
import { ProfileHighlights, ProfileLinks } from './profile-highlights';
import { useEffect, useRef, useState } from 'react';
import { firstName, MAX_NAME_LENGTH, PAGE_SIZE, searchPath } from '../../../packages/shared/profile';
import { STORIES_PER_PAGE, debateCommand, debatePath, type SearchResponse } from '../../../packages/shared/debate';
import { demoProfiles, sampleEditor, sampleName, sampleSearch } from '../../../packages/shared/demo-profiles';
import { Brand, SearchBox } from './brand';
import { Challenge } from './challenge';
import { copyText, responseData, write } from './api';
import { DebateOverview, forgetDebate } from './debate';
import { ProfileAsk } from './profile-ask';
import { ImageGrid, KnowledgePanel, PeopleAlsoAsk, RelatedSearches, ResultCards } from './results';
import { SearchNavigation, searchView, searchViewPath, selectResults, viewLabels } from './search-navigation';
import { SearchOverview } from './search-overview';

const webFilters = ['All', 'Web', 'Reference'] as const;
type WebFilter = typeof webFilters[number];

function isReference(result: { displayUrl: string }) {
  return /^en\.(wikipedia|wiktionary)\.org\//i.test(result.displayUrl);
}

const searchInputId = 'results-search-input';
const sample = demoProfiles[sampleName].panel;

function SearchPlaceholder({ view }: { view: ReturnType<typeof searchView> }) {
  return <div role="status">
    <span className="sr-only">Fetching search results</span>
    <div className="search-placeholder" aria-hidden="true">
      {view === 'all' && <div className="placeholder-overview">
        <span className="placeholder-label" />
        <span className="placeholder-heading" />
        <span className="placeholder-line" />
        <span className="placeholder-line short" />
      </div>}
      {view === 'images' ? <div className="image-grid">
        {[0, 1, 2, 3].map(index => <span className="placeholder-image" key={index} />)}
      </div> : [0, 1, 2].map(index => <div className="placeholder-result" key={index}>
        <div className="placeholder-source"><span className="placeholder-icon" /><span className="placeholder-label" /></div>
        <span className="placeholder-heading" />
        <span className="placeholder-line" />
        <span className="placeholder-line short" />
      </div>)}
    </div>
  </div>;
}

function SampleSearch() {
  return <section className="search-overview" aria-labelledby="sample-search-heading">
    <header className="overview-header"><h2 id="sample-search-heading">Sample search</h2></header>
    <h3 className="overview-query">{sampleName}</h3>
    <p className="overview-summary">{sample?.description}</p>
    <a className="overview-ask" href={sampleSearch}>Preview this example</a>
  </section>;
}

export function Search({ examplePhotos }: { examplePhotos: string[] }) {
  const [example, setExample] = useState(false);
  const basePath = example ? sampleSearch : undefined;
  const [name, setName] = useState('');
  const [startingDebate, setStartingDebate] = useState(false);
  const [view, setView] = useState<ReturnType<typeof searchView>>('all');
  const [filter, setFilter] = useState<WebFilter>('All');
  const [newest, setNewest] = useState(false);
  const [directLink, setDirectLink] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [lookup, setLookup] = useState<SearchResponse>();
  const [error, setError] = useState('');
  const [page, setPage] = useState(1);
  const [reporting, setReporting] = useState(false);
  const [challenge, setChallenge] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [message, setMessage] = useState('');
  const [manualLink, setManualLink] = useState('');
  const [shareStatus, setShareStatus] = useState('');
  const [askOpen, setAskOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const serverOffset = useRef(0);
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const q = firstName(params);
    const direct = params.get('profile') === '1' ? null : params.get('debate');
    const starting = /^set\s*:/u.test(q) && direct === null && params.get('profile') !== '1';
    setStartingDebate(starting);
    setDirectLink(direct !== null);
    setName(q);
    setView(searchView(params));
    setNewest(params.get('sort') === 'newest');
    setLoaded(true);
    if (!q && !params.has('debate') && params.get('template') === 'maple-quill') {
      setExample(true);
      setName(sampleName);
      setLookup({ status: 'published', profile: demoProfiles[sampleName], hasPhoto: true, photoCount: examplePhotos.length });
      document.title = sampleName + ' · Googule';
      return;
    }
    if (starting || (!q && direct === null)) return;
    if (q) document.title = q + ' · Googule';
    let abort: AbortController | undefined;
    let displayedDebate = '';
    let refresh: AbortController | undefined;
    function load() {
      const current = new URLSearchParams(location.search);
      const request = new URLSearchParams({ q: firstName(current), canonical: '1' });
      if (current.get('profile') === '1') request.set('profile', '1');
      else if (direct !== null) request.set('debate', direct);
      abort?.abort();
      refresh?.abort();
      displayedDebate = '';
      abort = new AbortController();
      const { signal } = abort;
      setLookup(undefined);
      setPage(1);
      setAskOpen(false);
      setShareStatus('');
      setManualLink('');
      setError('');
      fetch('/api/search?' + request, { signal: AbortSignal.any([signal, AbortSignal.timeout(35000)]), cache: 'no-store' })
        .then(response => {
          const date = Date.parse(response.headers.get('date') ?? '');
          if (!signal.aborted && Number.isFinite(date)) serverOffset.current = date - Date.now();
          return responseData<SearchResponse>(response);
        })
        .then(result => {
          if (signal.aborted) return;
          setError('');
          setLookup(result);
          if (result.status === 'debate') {
            displayedDebate = result.debate.id;
            if (direct !== null) {
              setName(result.debate.topic);
              document.title = result.debate.topic + ' · Googule';
            }
          } else if (result.status === 'debate-inactive' && direct) {
            forgetDebate(direct);
          }
        })
        .catch((err: Error) => { if (!signal.aborted) setError(err.message); });
    }
    function restore(event: PageTransitionEvent) {
      if (event.persisted) load();
    }
    async function recheck() {
      if (!displayedDebate || document.hidden) return;
      const id = displayedDebate;
      refresh?.abort();
      refresh = new AbortController();
      const signal = AbortSignal.any([refresh.signal, AbortSignal.timeout(8000)]);
      try {
        const response = await fetch('/api/search?debate=' + id, { signal, cache: 'no-store' });
        const result = await responseData<SearchResponse>(response);
        if (!signal.aborted && result.status === 'debate-inactive') {
          if (direct === null) return load();
          displayedDebate = '';
          forgetDebate(id);
          setManualLink('');
          setLookup(result);
        }
      } catch {
        // A temporary connection failure leaves the original expiry timer in effect.
      }
    }
    function sync(event: StorageEvent) {
      if (event.key === 'googule-active-debate') void recheck();
    }
    // Skip mounts discarded before the first request (including React Strict Mode).
    let disposed = false;
    queueMicrotask(() => { if (!disposed) load(); });
    const checkCurrent = window.setInterval(recheck, 30000);
    document.addEventListener('visibilitychange', recheck);
    window.addEventListener('storage', sync);
    window.addEventListener('pageshow', restore);
    return () => {
      disposed = true;
      abort?.abort();
      refresh?.abort();
      window.clearInterval(checkCurrent);
      document.removeEventListener('visibilitychange', recheck);
      window.removeEventListener('storage', sync);
      window.removeEventListener('pageshow', restore);
    };
  }, [examplePhotos]);

  const profileName = lookup?.status === 'published' ? lookup.canonicalName ?? name : name;

  async function report() {
    setBusy(true);
    setMessage('');
    try {
      const result = await write<{ status: string }>('/api/report', { name: profileName, challenge });
      setMessage(result.status === 'duplicate' ? 'You already reported this name.' : 'Thanks. Your report has been received.');
      setReporting(false);
    } catch (err) {
      setMessage((err as Error).message);
      setChallenge('');
      setAttempt((value) => value + 1);
    } finally { setBusy(false); }
  }

  const debate = lookup?.status === 'debate' ? lookup.debate : undefined;
  useEffect(() => {
    if (!debate) return;
    const expire = () => {
      forgetDebate(debate.id);
      setLookup({ status: 'debate-inactive' });
    };
    const timer = window.setTimeout(expire, Math.max(0, debate.expiresAt - Date.now() - serverOffset.current));
    return () => window.clearTimeout(timer);
  }, [debate]);
  const profile = lookup?.status === 'published' ? lookup.profile : undefined;
  const web = lookup?.status === 'web' ? lookup : undefined;
  const canFilter = web && web.results.some(isReference) && web.results.some(item => !isReference(item));
  const results = web && canFilter && filter !== 'All'
    ? web.results.filter(item => isReference(item) === (filter === 'Reference'))
    : web?.results ?? (profile ? selectResults(profile.results, view, newest) : []);
  const resultsView = web ? 'all' : view;
  const total = debate
    ? ((debate.stories?.length ?? 0) >= STORIES_PER_PAGE ? 2 : 1)
    : Math.ceil(results.length / PAGE_SIZE);
  useEffect(() => {
    function readPage() {
      const params = new URLSearchParams(location.search);
      setView(searchView(params));
      setNewest(params.get('sort') === 'newest');
      setFilter(webFilters.find(item => item === params.get('source')) ?? 'All');
      const number = Number(params.get('page'));
      setPage(Number.isSafeInteger(number) && number > 0 && number <= total ? number : 1);
    }
    readPage();
    window.addEventListener('popstate', readPage);
    return () => window.removeEventListener('popstate', readPage);
  }, [total, lookup]);
  const start = (page - 1) * PAGE_SIZE;
  const pageResults = results.slice(start, start + PAGE_SIZE);
  const showProfile = profile && view === 'all';
  const showQuestions = showProfile && page === 1;
  const stories = showQuestions && !newest
    ? pageResults.slice(1).filter(result => result.category === 'news').slice(0, 4) : [];
  const remaining = pageResults.slice(1).filter(result => !stories.includes(result));
  const query = searchPath(profileName).slice('/search'.length);
  const approvedPhoto = lookup?.status === 'published' && lookup.hasPhoto ? '/api/photo' + query : undefined;
  const pictures = example ? examplePhotos : approvedPhoto && lookup?.status === 'published'
    ? Array.from({ length: lookup.photoCount ?? 1 }, (_, index) => approvedPhoto + '&index=' + index + '&v=' + (lookup.photoRevision ?? 0))
    : [];

  function navigateProfile(url: URL) {
    history.pushState(null, '', url);
    setView(searchView(url.searchParams));
    setNewest(url.searchParams.get('sort') === 'newest');
    setPage(1);
    setAskOpen(false);
    setShareStatus('');
    setManualLink('');
    heading.current?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }

  function goToPage(number: number, source = filter) {
    const url = new URL(location.href);
    if (source === 'All') url.searchParams.delete('source');
    else url.searchParams.set('source', source);
    setFilter(source);
    if (number === 1) url.searchParams.delete('page');
    else url.searchParams.set('page', String(number));
    history.pushState(null, '', url);
    setPage(number);
    heading.current?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }

  async function copySearchLink() {
    let path = searchPath(name);
    if (debate) path = debatePath(debate.id);
    else if (profile) path = searchViewPath(profileName, view, newest, basePath);
    if (canFilter && filter !== 'All') path += '&source=' + filter;
    if (page > 1) path += '&page=' + page;
    const link = new URL(path, location.origin).href;
    const status = await copyText(link);
    setManualLink(status === 'Link copied.' ? '' : link);
    setShareStatus(status);
    document.getElementById('share-status')?.showPopover();
  }

  const toggleAsk = () => setAskOpen((open) => !open);

  return <>
    <div id="search-top" />
    <nav className="search-rail" aria-label="Quick links">
      <a className="rail-brand" href="/" aria-label="Googule home">G<span>u</span></a>
      <a href={example ? sampleEditor : '/create'} title="Create profile" aria-label="Create profile"><SquarePen size={19} /></a>
      <a href="#search-top" title="Back to top" aria-label="Back to top"><ArrowUp size={20} /></a>
    </nav>
    <header className="search-header">
      <Brand />
      <SearchBox initial={startingDebate && debateCommand(name)?.topic === '' ? name + ' ' : name} key={name} inputId={searchInputId} />
      {(profile || debate || web) && <button className="share-search" type="button" aria-label="Copy link"
        title="Copy link" onClick={copySearchLink}><Share2 size={18} /></button>}
      <button type="button" className="guest-avatar" popoverTarget="guest-menu" aria-label="Guest menu, not signed in" title="Not signed in">
        <svg width="32" height="32" viewBox="0 0 32 32" aria-hidden="true" fill="currentColor">
          <circle cx="16" cy="16" r="16" fill="var(--line)" />
          <circle cx="16" cy="12" r="6" />
          <path d="M4 26.58C5 22 10 20 16 20s11 2 12 6.58a16 16 0 0 1-24 0Z" />
        </svg>
      </button>
      <div id="guest-menu" popover="auto">
        <p>Not signed in</p>
        <a href="/create">Create profile</a>
        {(profile || debate || web) && <button type="button" onClick={copySearchLink}>
          {debate ? 'Copy debate link' : 'Copy search link'}
        </button>}
      </div>
      <div id="share-status" popover="auto">
        <span role="status">{shareStatus}</span>
        {manualLink && <input aria-label="Share link" readOnly value={manualLink} onFocus={event => event.target.select()} />}
      </div>
    </header>
    <div className="search-navigation">
      {canFilter && <nav className="search-tabs" aria-label="Filter results">
        {webFilters.map(source => <button className="search-tab source-filter" type="button" key={source}
          aria-current={filter === source ? 'page' : undefined} onClick={() => goToPage(1, source)}>{source}</button>)}
      </nav>}
      {profile && <SearchNavigation name={profileName} basePath={basePath} view={view} newest={newest}
        onNavigate={navigateProfile} onAsk={toggleAsk} askOpen={askOpen} />}
    </div>
    <main className="search-main">
      {(profile || web || debate) && <h1 ref={heading} tabIndex={-1} className="sr-only">{viewLabels[resultsView]} results for {name}</h1>}
      {debate && <DebateOverview key={debate.id} page={page} debate={debate} onEnd={() => {
        forgetDebate(debate.id);
        setLookup({ status: 'debate-inactive' });
      }} />}
      {(!loaded || (!startingDebate && !lookup && !error && (name || directLink))) && <SearchPlaceholder view={view} />}
      {loaded && !name && !directLink && !lookup && !error && !startingDebate && <SampleSearch />}
      {startingDebate && <p>Enter <code>set:yes</code> or <code>set:no</code> followed by the topic you want to debate.</p>}
      {lookup?.status === 'debate-inactive' && <h1 className="empty-title">This debate is no longer active.</h1>}
      {error && <p className="error" role="alert">{error}</p>}
      {!error && lookup?.status === 'missing' && <>
        <h1 className="empty-title">No results</h1>
        {name.length <= MAX_NAME_LENGTH && <a className="secondary" href={'/create?' + new URLSearchParams({ q: name })}>
          Create a profile for “{name}”
        </a>}
      </>}
      {error && <div className="actions">
        <button className="secondary" onClick={() => location.reload()}>Retry search</button>
        {name && !directLink && <a className="secondary" rel="noreferrer"
          href={'https://www.google.com/search?' + new URLSearchParams({ q: name })}>Search Google</a>}
      </div>}
      {lookup?.status === 'unavailable' && <h1 className="empty-title">This search is unavailable.</h1>}
      {(profile || web) && <>
        {showProfile && (profile.panel || pictures.length > 0 || profile.results.some(result => result.featured)) && <section className="profile-intro" aria-label="Profile overview">
          {example && <a className="use-example" href={sampleEditor}><SquarePen size={15} />Use template</a>}
          <h2>{profile.panel?.title ?? profileName}</h2>
          {profile.panel?.subtitle && <p>{profile.panel.subtitle}</p>}
          {page === 1 && <ProfileHighlights profile={profile} pictures={pictures}
            label={profile.panel?.title ?? profileName} />}
        </section>}
        <div className="results-grid">
          <div className="results-column">
            {profile && view === 'all' && page === 1 &&
              <SearchOverview name={name} profile={profile} onAsk={askOpen ? undefined : () => setAskOpen(true)} />}
            {askOpen && profile && <ProfileAsk profile={profile} name={name} onClose={toggleAsk} />}
            {profile && view === 'images' ? <ImageGrid images={pictures.map(url => ({ title: profile.panel?.title ?? name, url, thumb: url }))} /> : <>
              {results.length > 0 ? <ResultCards pictures={pictures} results={showQuestions ? pageResults.slice(0, 1) : pageResults} start={start} query={name} /> :
                <p className="result-stats">No results in {viewLabels[view]} for “{name}”.</p>}
              {showQuestions && <>
                <PeopleAlsoAsk panel={profile.panel} results={profile.results} />
                {stories.length > 0 && <section className="top-stories">
                  <h2>Top stories</h2>
                  <ResultCards compact pictures={pictures} results={stories} query={name} />
                  <a href={searchViewPath(profileName, 'news', newest, basePath)}>All news</a>
                </section>}
                {remaining.length > 0 && <ResultCards pictures={pictures} results={remaining} start={1} query={name} />}
              </>}
              {showProfile && !profile.panel && <RelatedSearches name={name} />}
            </>}
          </div>
          {showProfile && profile.panel && <aside className="profile-sidebar" aria-label="Profile information">
            <KnowledgePanel panel={profile.panel} inSearch />
            <ProfileLinks profile={profile} />
            <RelatedSearches name={name} panel={profile.panel} />
          </aside>}
        </div>
      </>}
      {total > 1 && <nav className="pagination pagination-pages" aria-label="Results pages">
        {page > 1 && <button onClick={() => goToPage(page - 1)}>Previous</button>}
        {Array.from({ length: total }, (_, index) => index + 1).map(number =>
          <button key={number} aria-current={number === page ? 'page' : undefined}
            aria-label={'Page ' + number} onClick={() => goToPage(number)}>{number}</button>)}
        {page < total && <button onClick={() => goToPage(page + 1)}>Next</button>}
      </nav>}
      {profile && !example && <div id="report-name" className="report" tabIndex={-1}>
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
