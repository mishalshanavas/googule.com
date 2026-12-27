import { ChevronDown, Sparkles } from 'lucide-react';
import { RESULT_CATEGORIES, isResultCategory, searchPath, webViews, type Result, type ResultCategory } from '../../../packages/shared/profile';

type SearchView = 'all' | 'images' | ResultCategory;

const mainViews = ['all', 'images', 'shopping', 'videos', 'maps', 'short-videos'] as const;
const moreViews = ['news', 'books'] as const;
const compactViews = [...mainViews.slice(2), ...moreViews];

export const viewLabels = { all: 'All', images: 'Images', ...RESULT_CATEGORIES } as const;

export function searchView(params: URLSearchParams): SearchView {
  const view = params.get('view');
  if (view === 'all' || view === 'images' || isResultCategory(view)) return view;
  return params.get('tbm') === 'isch' ? 'images' : 'all';
}

export function selectResults(results: Result[], view: SearchView, newest: boolean) {
  const matching = view === 'all' ? results : results.filter((result) => result.category === view);
  return newest ? matching.toSorted((a, b) => (b.date ?? '').localeCompare(a.date ?? '')) : matching;
}

export function searchViewPath(name: string, view: SearchView, newest: boolean) {
  return searchPath(name) + (view === 'all' ? '' : '&view=' + view) + (newest ? '&sort=newest' : '');
}

export function SearchNavigation({ name, view, newest, web = false, onAsk, askOpen }: {
  name: string; view: SearchView; newest: boolean; web?: boolean; onAsk?: () => void; askOpen?: boolean;
}) {
  return <nav className="search-tabs" aria-label="Search sections">
    {onAsk && <button type="button" className="search-tab ai-tab" aria-expanded={askOpen}
      aria-controls={askOpen ? 'profile-ask' : undefined} onClick={onAsk}>
      <Sparkles size={15} aria-hidden="true" /> AI Mode
    </button>}
    <div className="search-tabs-track">
      {(web ? webViews : mainViews).map((section) => <a key={section} className="search-tab" href={searchViewPath(name, section, !web && newest)}
        aria-current={view === section ? 'page' : undefined}>{viewLabels[section]}</a>)}
    </div>
    {!web && <>
      <details className="search-menu" name="search-controls">
        <summary className="search-tab" data-active={view === 'news' || view === 'books' || undefined}
          data-compact-active={view !== 'all' && view !== 'images' || undefined}>
          More<ChevronDown aria-hidden="true" size={14} />
        </summary>
        <div className="search-menu-links">
          {compactViews.map((section) => <a key={section}
            className={section === 'news' || section === 'books' ? undefined : 'narrow-tab'}
            href={searchViewPath(name, section, newest)}
            aria-current={view === section ? 'page' : undefined}>{viewLabels[section]}</a>)}
        </div>
      </details>
      <details className="search-menu search-tools" name="search-controls">
        <summary className="search-tab" data-active={newest || undefined}>Tools<ChevronDown aria-hidden="true" size={14} /></summary>
        <div className="search-menu-links">
          <a href={searchViewPath(name, view, false)} aria-current={!newest ? 'true' : undefined}>Default order</a>
          <a href={searchViewPath(name, view, true)} aria-current={newest ? 'true' : undefined}>Newest first</a>
        </div>
      </details>
    </>}
  </nav>;
}
