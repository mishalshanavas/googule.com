import { useRef, useState, type ReactNode } from 'react';
import { PAGE_SIZE, resultDestination, type Profile, type Result } from '../../../packages/shared/profile';
import { ProfileHighlights, ProfileLinks, type HighlightActions } from './profile-highlights';
import { KnowledgePanel, PeopleAlsoAsk, RelatedSearches, ResultCards, type RenderResult } from './results';
import '../app/search/profile.css';

type ProfileProps = {
  preview?: boolean;
  profile: Profile;
  name: string;
  pictures: string[];
};

export function ProfileResults({ preview, profile, name, pictures, results = profile.results, newest, newsLink, action, renderResult, editor }: ProfileProps & {
  results?: Result[];
  newest?: boolean;
  newsLink?: string | (() => void);
  action?: ReactNode;
  renderResult?: RenderResult;
  editor?: {
    heading: ReactNode;
    about: (website?: URL) => ReactNode;
    questions: ReactNode;
    links: ReactNode;
    related: ReactNode;
    highlights: HighlightActions;
  };
}) {
  const layout = useRef<HTMLDivElement>(null);
  const { panel } = profile;
  const leadSite = profile.results[0] && resultDestination(profile.results[0].displayUrl);
  const website = panel?.hiddenSections?.includes('website') ? undefined :
    panel?.website ? resultDestination(panel.website) : leadSite && profile.results.map(r => resultDestination(r.displayUrl))
    .find(url => url?.origin === leadSite.origin && url.pathname === '/' && !url.search && !url.hash);
  function jump(selector: string) {
    const target = layout.current?.querySelector<HTMLElement>(selector);
    if (!target) return;
    target.tabIndex = -1;
    target.focus({ preventScroll: true });
    target.scrollIntoView({ block: 'start' });
  }
  const title = panel?.title || name;
  const hasQuestions = !panel?.hiddenSections?.includes('questions') && (!!panel || !!profile.results[0]?.snippet.trim());
  const leadCount = Math.min(results.length, newest ? 2 : 1);
  const grouped = newest ? [] : results.slice(leadCount, PAGE_SIZE);
  const stories = grouped.filter(result => result.category === 'stories');
  const news = grouped.filter(result => result.category === 'news').slice(0, 4);
  const remaining = results.slice(leadCount).filter(result => !stories.includes(result) && !news.includes(result));

  function cards(items: Result[], compact = false, start = 0) {
    if (!items.length) return null;
    return <ResultCards pictures={pictures} results={items} query={name} compact={compact} start={start}
      renderResult={renderResult} originalResults={renderResult ? profile.results : undefined} />;
  }

  return <div className="profile-layout" ref={layout}>
    {(panel || pictures.length > 0 || profile.results.some(result => result.featured)) ?
      <section className="profile-intro" aria-label="Profile overview">
        <div className="profile-heading">
          <div className="profile-name">
            {editor ? editor.heading : <>
              <h2>{title}</h2>
              {panel?.subtitle && <p>{panel.subtitle}</p>}
            </>}
          </div>
          <nav className="profile-jumps" aria-label="Profile sections">
            <button type="button" aria-current="page" onClick={() => jump('.profile-intro')}>Overview</button>
            {!!pictures.length && <button type="button" onClick={() => layout.current?.querySelector<HTMLButtonElement>('.photo-mosaic > button')?.click()}>Photos</button>}
            {panel && <button type="button" onClick={() => jump('.knowledge-search')}>About</button>}
            {!!stories.length && <button type="button" onClick={() => jump('.profile-stories')}>Stories</button>}
            {!!news.length && <button type="button" onClick={() => jump('.top-stories')}>News</button>}
            {hasQuestions && <button type="button" onClick={() => jump('.paa')}>Questions</button>}
          </nav>
          {action}
        </div>
        <ProfileHighlights profile={profile} pictures={pictures} label={title} edit={editor?.highlights} />
      </section> : null}
    <div className="results-grid">
      <div className="results-column">
        {cards(results.slice(0, leadCount))}
        {editor ? editor.questions : hasQuestions && <PeopleAlsoAsk panel={panel} results={profile.results} />}
        {stories.length > 0 && <section className="profile-stories">
          <h2>Profile stories</h2>
          {cards(stories, false, leadCount)}
        </section>}
        {news.length > 0 && <section className="top-stories">
          <h2>Top stories</h2>
          {cards(news, true, leadCount + stories.length)}
          {typeof newsLink === 'function' ? <button type="button" onClick={newsLink}>All news</button> :
            newsLink && <a href={newsLink}>All news</a>}
        </section>}
        {cards(remaining, false, leadCount + stories.length + news.length)}
        {!editor && !panel && name && <RelatedSearches newTab={preview} name={name} />}
      </div>
      {(panel || editor) && <aside className={panel ? 'profile-sidebar' : 'extra-preview'} aria-label="Profile information">
        {panel && (editor ? editor.about(website) : <KnowledgePanel panel={panel} website={website} inSearch />)}
        {editor ? editor.links : <ProfileLinks profile={profile} />}
        {editor ? editor.related : name && <RelatedSearches newTab={preview} name={name} panel={panel} />}
      </aside>}
    </div>
  </div>;
}

export function MoreProfileResults({ profile, pictures, name, preview, children }: ProfileProps & { children: ReactNode }) {
  const { panel } = profile;
  return <>
    {(panel || pictures.length > 0 || profile.results.some(result => result.featured)) &&
      <section className="profile-intro" aria-label="Profile overview">
        <h2>{panel?.title ?? name}</h2>
        {panel?.subtitle && <p>{panel.subtitle}</p>}
      </section>}
    <div className="results-grid">
      <div className="results-column">
        {children}
        {!panel && <RelatedSearches name={name} newTab={preview} />}
      </div>
      {panel && <aside className="profile-sidebar" aria-label="Profile information">
        <KnowledgePanel panel={panel} inSearch />
        <ProfileLinks profile={profile} />
        <RelatedSearches name={name} panel={panel} newTab={preview} />
      </aside>}
    </div>
  </>;
}

export function ResultPages({ page, total, goToPage }: {
  page: number; total: number; goToPage: (page: number) => void;
}) {
  if (total <= 1) return null;
  return <nav className="pagination pagination-pages" aria-label="Results pages">
    {page > 1 && <button type="button" onClick={() => goToPage(page - 1)}>Previous</button>}
    {Array.from({ length: total }, (_, index) => index + 1).map(number =>
      <button type="button" key={number} aria-current={number === page ? 'page' : undefined}
        aria-label={'Page ' + number} onClick={() => goToPage(number)}>{number}</button>)}
    {page < total && <button type="button" onClick={() => goToPage(page + 1)}>Next</button>}
  </nav>;
}

export function ProfileReview({ profile, name, pictures }: ProfileProps) {
  const [page, setPage] = useState(1);
  const [news, setNews] = useState(false);
  const preview = useRef<HTMLDivElement>(null);
  const start = (page - 1) * PAGE_SIZE;
  const items = news ? profile.results.filter(result => result.category === 'news') : profile.results;
  const results = items.slice(start, start + PAGE_SIZE);
  function navigate(number: number, newsOnly = news) {
    setPage(number);
    setNews(newsOnly);
    preview.current?.focus({ preventScroll: true });
    preview.current?.scrollIntoView({ block: 'start' });
  }
  const cards = <ResultCards pictures={pictures} results={results} start={start} query={name} />;
  return <div className="search-main profile-preview" tabIndex={-1} ref={preview}>
    {news ? <>
      <button type="button" className="search-tab" onClick={() => navigate(1, false)}>Back to all results</button>
      <div className="results-grid"><div className="results-column">{cards}</div></div>
    </> : page === 1 ?
      <ProfileResults preview profile={profile} pictures={pictures} name={name} results={results} newsLink={() => navigate(1, true)} /> :
      <MoreProfileResults preview profile={profile} pictures={pictures} name={name}>{cards}</MoreProfileResults>}
    <ResultPages page={page} total={Math.ceil(items.length / PAGE_SIZE)} goToPage={navigate}/>
  </div>;
}
