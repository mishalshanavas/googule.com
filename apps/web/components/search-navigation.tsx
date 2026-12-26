import { ChevronDown } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { RESULT_CATEGORIES, isResultCategory, searchPath, webViews, type Result, type ResultCategory } from '../../../packages/shared/profile';

type SearchView = 'all' | 'images' | ResultCategory;

const mainViews = ['all', 'images', 'shopping', 'videos', 'maps', 'short-videos'] as const;
const moreViews = ['news', 'books'] as const;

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

export function SearchNavigation({ name, view, newest, web = false }: { name: string; view: SearchView; newest: boolean; web?: boolean }) {
  const trackRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const track = trackRef.current;
    const active = track?.querySelector<HTMLElement>('[aria-current="page"]');
    if (track && active) track.scrollLeft = Math.max(0, active.offsetLeft + active.offsetWidth - track.clientWidth);
  }, [view]);

  return <nav className="search-tabs" aria-label="Search sections">
    <div className="search-tabs-track" ref={trackRef}>
      {(web ? webViews : mainViews).map((section) => <a key={section} className="search-tab" href={searchViewPath(name, section, !web && newest)}
        aria-current={view === section ? 'page' : undefined}>{viewLabels[section]}</a>)}
    </div>
    {!web && <>
      <details className="search-menu" name="search-controls">
        <summary className="search-tab" data-active={view === 'news' || view === 'books' || undefined}>
          More<ChevronDown aria-hidden="true" size={14} />
        </summary>
        <div className="search-menu-links">
          {moreViews.map((section) => <a key={section} href={searchViewPath(name, section, newest)}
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
