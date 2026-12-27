'use client';

import { useRef, useState } from 'react';
import { Search as SearchIcon, X } from 'lucide-react';
import { MAX_NAME_LENGTH, normalizeName, searchSubmissionPath } from '../../../packages/shared/profile';
import { SearchInputTools } from './search-input-tools';
import { ProfileAsk } from './profile-ask';

export function Brand({ size = 'header' }: { size?: 'home' | 'header' | 'compact' }) {
  return <a className={'wordmark wordmark-' + size} href="/" aria-label="Googule home">
    {size !== 'home' && <span className="brand-mark" aria-hidden="true">G</span>}
    {size !== 'compact' && <span aria-hidden="true">{size === 'home' ? 'Googule' : 'oogule'}</span>}
  </a>;
}

export function Rail() {
  return <aside className="rail" aria-label="Googule shortcuts">
    <a className="rail-btn" href="/" aria-label="Googule home" title="Home">
      <span className="rail-g" aria-hidden="true">G</span>
    </a>
    <a className="rail-btn" href="/create" aria-label="Create a search" title="Create a search">
      <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="currentColor" d="M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6z"/></svg>
    </a>
    <a className="rail-btn rail-settings" href="/search" aria-label="Open a search page" title="Search">
      <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="currentColor" d="M15.5 14h-.79l-.28-.27A6.47 6.47 0 0 0 16 9.5 6.5 6.5 0 1 0 9.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14"/></svg>
    </a>
  </aside>;
}

export function SearchBox({ initial = '', home = false, inputId, onAsk, askOpen = false }: {
  initial?: string; home?: boolean; inputId?: string; onAsk?: () => void; askOpen?: boolean;
}) {
  const [name, setName] = useState(initial);
  const [demoOpen, setDemoOpen] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const hasName = !!normalizeName(name);
  return <>
    <form className={home ? 'home-form' : 'search-form'} action="/search" method="get" role="search"
      onSubmit={(event) => {
        event.preventDefault();
        if (hasName) window.location.assign(searchSubmissionPath(name));
      }}>
      <div className="search-field">
        <button className="search-submit" aria-label="Search"><SearchIcon size={20} aria-hidden="true" /></button>
        <input ref={input} id={inputId} aria-label="Search" name="q" value={name} onChange={(event) => setName(event.target.value)}
          placeholder="Search for a name, question or keyword" maxLength={MAX_NAME_LENGTH} required autoComplete="off" autoFocus={home} />
        {name && <button type="button" className="clear-search" aria-label="Clear search" onClick={() => {
          setName('');
          input.current?.focus();
        }}>
          <X size={19} strokeWidth={2.5} aria-hidden="true" />
        </button>}
        <SearchInputTools onAsk={home ? () => setDemoOpen((open) => !open) : onAsk}
          askOpen={home ? demoOpen : askOpen} onText={(text) => {
          setName(text);
          input.current?.focus();
        }} />
      </div>
      {home && !demoOpen && <div className="home-actions">
        <button className="home-btn">Googule Search</button>
      </div>}
    </form>
    {demoOpen && <ProfileAsk onClose={() => setDemoOpen(false)} />}
  </>;
}
