import { ChevronDown } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { RESULT_CATEGORIES, isResultCategory, profilePath, type Result, type ResultCategory } from '../../../packages/shared/profile';

type SearchView = 'all' | 'images' | ResultCategory;

const mainViews = ['all', 'images', 'videos', 'news', 'short-videos', 'shopping'] as const;
const moreViews = ['maps', 'books', 'stories'] as const;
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

export function searchViewPath(name: string, view: SearchView, newest: boolean, basePath = profilePath(name)) {
  return basePath + (view === 'all' ? '' : '&view=' + view) + (newest ? '&sort=newest' : '');
}

export function SearchNavigation({ name, view, newest, basePath, onAsk, askOpen, onNavigate }: {
  basePath?: string;
  onNavigate?: (url: URL) => void;
  name: string; view: SearchView; newest: boolean; onAsk?: () => void; askOpen?: boolean;
}) {
  const track = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const row = track.current;
    const active = row?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!row || !active || !matchMedia('(max-width: 720px)').matches) return;
    function reveal() {
      if (!row || !active) return;
      const visible = row.getBoundingClientRect();
      const tab = active.getBoundingClientRect();
      if (tab.left < visible.left) row.scrollLeft += Math.floor(tab.left - visible.left);
      if (tab.right > visible.right - 20) row.scrollLeft += Math.ceil(tab.right - visible.right + 20);
    }
    reveal();
    let current = true;
    void document.fonts.ready.then(() => { if (current) reveal(); });
    return () => { current = false; };
  }, [name, view]);

  const tabs = [...mainViews, ...moreViews];
  return <nav className="search-tabs" aria-label="Search sections" onClick={event => {
      if (!onNavigate || event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey ||
          event.shiftKey || event.altKey || !(event.target instanceof Element)) return;
      const link = event.target.closest('a');
      if (!link) return;
      event.preventDefault();
      link.closest('details')?.removeAttribute('open');
      onNavigate(new URL(link.href));
    }}>
    <div className="search-tabs-track" ref={track}>
      {onAsk && <button type="button" className="search-tab ai-tab" aria-expanded={askOpen}
        aria-controls={askOpen ? 'profile-ask' : undefined} onClick={onAsk}>
        AI Mode
      </button>}
      {tabs.map((section) => <a key={section} className={'search-tab' + (section === 'maps' || section === 'books' || section === 'stories' ? ' mobile-section' : '')}
        href={searchViewPath(name, section, newest, basePath)}
        aria-current={view === section ? 'page' : undefined}>{viewLabels[section]}</a>)}
    </div>
    <details className="search-menu search-more" name="search-controls">
      <summary className="search-tab" data-active={view === 'maps' || view === 'books' || view === 'stories' || undefined}
        data-compact-active={view !== 'all' && view !== 'images' || undefined}>
        More<ChevronDown aria-hidden="true" size={14} />
      </summary>
      <div className="search-menu-links">
        {compactViews.map((section) => <a key={section}
          className={section === 'maps' || section === 'books' || section === 'stories' ? undefined : 'narrow-tab'}
          href={searchViewPath(name, section, newest, basePath)}
          aria-current={view === section ? 'page' : undefined}>{viewLabels[section]}</a>)}
      </div>
    </details>
    <details className="search-menu search-tools" name="search-controls">
      <summary className="search-tab" data-active={newest || undefined}>Tools<ChevronDown aria-hidden="true" size={14} /></summary>
      <div className="search-menu-links">
        <a href={searchViewPath(name, view, false, basePath)} aria-current={!newest ? 'true' : undefined}>Default order</a>
        <a href={searchViewPath(name, view, true, basePath)} aria-current={newest ? 'true' : undefined}>Newest first</a>
      </div>
    </details>
  </nav>;
}
