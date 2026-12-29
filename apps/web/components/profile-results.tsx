import { useRef, type ReactNode } from 'react';
import { PAGE_SIZE, resultDestination, type Profile, type Result } from '../../../packages/shared/profile';
import { ProfileHighlights, ProfileLinks } from './profile-highlights';
import { KnowledgePanel, PeopleAlsoAsk, RelatedSearches, ResultCards } from './results';
import '../app/search/profile.css';

export function ProfileResults({ preview, profile, name, pictures, results = profile.results, newest, newsLink, action, onEdit }: {
  preview?: boolean;
  profile: Profile;
  name: string;
  pictures: string[];
  results?: Result[];
  newest?: boolean;
  newsLink?: string;
  action?: ReactNode;
  onEdit?: (index: number) => void;
}) {
  const layout = useRef<HTMLDivElement>(null);
  const { panel } = profile;
  const leadSite = profile.results[0] && resultDestination(profile.results[0].displayUrl);
  const website = leadSite && profile.results.map(r => resultDestination(r.displayUrl))
    .find(url => url?.origin === leadSite.origin && url.pathname === '/' && !url.search && !url.hash);
  function jump(selector: string) {
    const target = layout.current?.querySelector<HTMLElement>(selector);
    if (!target) return;
    target.tabIndex = -1;
    target.focus({ preventScroll: true });
    target.scrollIntoView({ block: 'start' });
  }
  const title = panel?.title || name;
  const leadCount = !newest && results[1]?.category === 'news' ? 1 : 2;
  const stories = newest ? [] : results.slice(leadCount, PAGE_SIZE).filter(result => result.category === 'news').slice(0, 4);
  const remaining = results.slice(leadCount).filter(result => !stories.includes(result));

  function cards(items: Result[], compact = false, start = 0) {
    if (!items.length) return null;
    return <ResultCards pictures={pictures} results={items} query={name} compact={compact} start={start}
      onEdit={onEdit} originalResults={onEdit ? profile.results : undefined} />;
  }

  return <div className="profile-layout" ref={layout}>
    {(panel || pictures.length > 0 || profile.results.some(result => result.featured)) &&
      <section className="profile-intro" aria-label="Profile overview">
        <div className="profile-heading">
          <div className="profile-name">
            <h2>{title}</h2>
            {panel?.subtitle && <p>{panel.subtitle}</p>}
          </div>
          <nav className="profile-jumps" aria-label="Profile sections">
            <button type="button" aria-current="page" onClick={() => jump('.profile-intro')}>Overview</button>
            {!!pictures.length && <button type="button" onClick={() => layout.current?.querySelector<HTMLButtonElement>('.photo-mosaic > button')?.click()}>Photos</button>}
            {panel && <button type="button" onClick={() => jump('.profile-sidebar')}>About</button>}
            {!!stories.length && <button type="button" onClick={() => jump('.top-stories')}>News</button>}
            {(panel || profile.results.length > 0) && <button type="button" onClick={() => jump('.paa')}>Questions</button>}
          </nav>
          {action}
        </div>
        <ProfileHighlights profile={profile} pictures={pictures} label={title} />
      </section>}
    <div className="results-grid">
      <div className="results-column">
        {cards(results.slice(0, leadCount))}
        <PeopleAlsoAsk panel={panel} results={profile.results} />
        {stories.length > 0 && <section className="top-stories">
          <h2>Top stories</h2>
          {cards(stories, true, leadCount)}
          {newsLink && <a href={newsLink}>All news</a>}
        </section>}
        {cards(remaining, false, leadCount + stories.length)}
        {!panel && name && <RelatedSearches newTab={preview} name={name} />}
      </div>
      {panel && <aside className="profile-sidebar" aria-label="Profile information">
        <KnowledgePanel panel={panel} website={website} inSearch />
        <ProfileLinks profile={profile} />
        {name && <RelatedSearches newTab={preview} name={name} panel={panel} />}
      </aside>}
    </div>
  </div>;
}
